import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { TIME_SLOTS } from '../../src/lib/constants.js';
import { addDays, slotToISO, toDateKey } from '../../src/lib/dates.js';
import { createApp } from '../src/app.js';
import { createToken } from '../src/tokens.js';
import { useTestDatabase } from './database.js';

const SECRET = 'only-used-by-these-tests-0123456789';
const HOME = { label: 'Home', line1: '7 Lake View', city: 'Pune', state: 'Maharashtra', postal_code: '411001' };
const QUOTE_SERVICE = 'pigeon-net-installation'; // priced on site, so the booking total is 0
const ISO_TIME = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
const ORDER_ID = expect.stringMatching(/^ord_[0-9a-f-]{36}$/);
const PAYMENT_ID = expect.stringMatching(/^pay_[0-9a-f-]{36}$/);
const WRONG_ORDER = "This payment doesn't match your booking. Please try again.";
const SLOT_STARTED = "This booking's slot has already started. Reschedule it to a later one first.";
const slotInDays = (days) => slotToISO(toDateKey(addDays(new Date(), days)), TIME_SLOTS[1]);

const db = useTestDatabase();
let app;
let rahul;
let priya;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  app = createApp({ corsOrigins: [], jwtSecret: SECRET, pool: db.pool });
  rahul = await addUser('rahul@example.com');
  priya = await addUser('priya@example.com');
});

afterEach(() => vi.restoreAllMocks());

async function addUser(email) {
  const [{ insertId: id }] = await db.pool.query('INSERT INTO users SET ?', [
    { full_name: 'Test', email, password_hash: 'x'.repeat(60), created_at: new Date() },
  ]);
  return { id, token: createToken(id, SECRET) };
}

function send(user, method, path, body) {
  const req = request(app)[method](path);
  if (user) req.set('Authorization', `Bearer ${user.token}`);
  return req.send(body);
}

async function book(user, payment_method = 'online', service_id = 'tap-leaking') {
  const res = await send(user, 'post', '/bookings', {
    request_id: randomUUID(), service_id, bhk: null, quantity: 1, custom_address: HOME, scheduled_at: slotInDays(2), payment_method,
  });
  return res.body.data;
}

const show = async (user, id) => (await send(user, 'get', `/bookings/${id}`)).body.data;
const startPayment = (user, booking_id) => send(user, 'post', '/payments/checkout-session', { booking_id });
const confirm = (user, booking_id, order_id) => send(user, 'post', '/payments/confirm', { booking_id, order_id });
const payAfter = (user, booking_id) => send(user, 'post', '/payments/pay-after-service', { booking_id });
const cancel = (user, id) => send(user, 'patch', `/bookings/${id}`, { status: 'cancelled' });
const listPayments = async (user) => (await send(user, 'get', '/payments')).body.data;
const startOrder = async (user, id) => (await startPayment(user, id)).body.data.order_id;
const pay = async (user, id) => confirm(user, id, await startOrder(user, id));

const setSlot = (id, slot) => db.pool.query('UPDATE bookings SET scheduled_at = ? WHERE id = ?', [new Date(slot), id]);
const setStatus = (id, status) => db.pool.query('UPDATE bookings SET status = ? WHERE id = ?', [status, id]);
// every column, including the order id that the API leaves out
const readRows = async (id) => (await db.pool.query(
  'SELECT b.status AS booking_status, p.* FROM bookings b JOIN payments p ON p.booking_id = b.id WHERE b.id = ?', [id]
))[0];

// refused with this status, and the booking and payment are as they were
async function expectRefused(id, request, status, message = expect.any(String)) {
  const before = await readRows(id);
  const res = await request();
  expect(res.status).toBe(status);
  expect(res.body.message).toEqual(message);
  expect(await readRows(id)).toEqual(before);
  return res;
}

describe('paying online', () => {
  it('starts an order, then confirms the booking and records the payment', async () => {
    const { payment, ...booking } = await book(rahul);
    const session = await startPayment(rahul, booking.id);
    expect(session.status).toBe(200);
    expect(session.body).toEqual({ data: { booking_id: booking.id, order_id: ORDER_ID, amount: 184, currency: 'INR' } });
    expect(await show(rahul, booking.id)).toEqual({ ...booking, payment }); // nothing is paid yet

    const res = await confirm(rahul, booking.id, session.body.data.order_id);
    expect(res.status).toBe(200);
    const paid = { ...payment, provider: 'simulated_card', provider_payment_id: PAYMENT_ID, status: 'succeeded', paid_at: ISO_TIME };
    // toEqual, so user_id would fail it
    expect(res.body).toEqual({ data: { booking: { ...booking, status: 'confirmed', payment: paid }, payment: paid } });
    expect(await show(rahul, booking.id)).toEqual(res.body.data.booking);
    expect(Math.abs(new Date(res.body.data.payment.paid_at) - Date.now())).toBeLessThan(10_000);
  });

  it('gives the same order again for the same unpaid booking, and another one for another booking', async () => {
    const [first, second] = [await book(rahul), await book(rahul)];
    const session = (await startPayment(rahul, first.id)).body;
    expect((await startPayment(rahul, first.id)).body).toEqual(session);
    expect(await startOrder(rahul, second.id)).not.toBe(session.data.order_id);
  });

  it.each([1, 2, 3])('gives one order when it is asked for twice at once (round %i)', async () => {
    const { id } = await book(rahul);
    const [first, second] = await Promise.all([startOrder(rahul, id), startOrder(rahul, id)]);
    expect(first).toEqual(ORDER_ID);
    expect(second).toBe(first);
    expect((await confirm(rahul, id, first)).status).toBe(200);
  });

  it('needs the order that belongs to the booking', async () => {
    const [mine, other] = [await book(rahul), await book(rahul)];
    const otherOrder = await startOrder(rahul, other.id);
    await expectRefused(mine.id, () => confirm(rahul, mine.id, otherOrder), 409, WRONG_ORDER); // it has none yet
    const order = await startOrder(rahul, mine.id);
    for (const wrong of [otherOrder, 'ord_wrong', order.toUpperCase()]) {
      await expectRefused(mine.id, () => confirm(rahul, mine.id, wrong), 409, WRONG_ORDER);
    }
    expect((await confirm(rahul, mine.id, order)).status).toBe(200);
    await expectRefused(mine.id, () => confirm(rahul, mine.id, otherOrder), 409, WRONG_ORDER);
  });

  it('paying twice returns the first payment', async () => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    const first = await confirm(rahul, id, order);
    const rows = await readRows(id);
    const second = await confirm(rahul, id, order);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await readRows(id)).toEqual(rows);
    await expectRefused(id, () => startPayment(rahul, id), 409, 'This booking is already paid.');
  });

  it('is refused when there is nothing to pay', async () => {
    const { id } = await book(rahul, 'online', QUOTE_SERVICE);
    const message = 'There is nothing to pay online for this booking.';
    await expectRefused(id, () => startPayment(rahul, id), 409, message);
    await expectRefused(id, () => confirm(rahul, id, 'ord_1'), 409, message);
    expect((await payAfter(rahul, id)).body.data).toMatchObject({ status: 'confirmed', total_amount: 0 });
  });
});

describe('pay after service', () => {
  it('confirms the booking and leaves the payment pending', async () => {
    const booking = await book(rahul);
    const res = await payAfter(rahul, booking.id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: { ...booking, status: 'confirmed', payment: { ...booking.payment, provider: 'pay_after_service' } },
    });
    expect(await show(rahul, booking.id)).toEqual(res.body.data);
    expect((await payAfter(rahul, booking.id)).body).toEqual(res.body); // again changes nothing
  });

  it('can be chosen after starting an online payment, and the other way round', async () => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    expect((await payAfter(rahul, id)).status).toBe(200);
    expect(await startOrder(rahul, id)).toBe(order);
    expect((await confirm(rahul, id, order)).body.data).toMatchObject({
      booking: { status: 'confirmed' }, payment: { provider: 'simulated_card', status: 'succeeded' },
    });
  });

  it('never undoes a payment', async () => {
    const { id } = await book(rahul);
    const { booking } = (await pay(rahul, id)).body.data;
    const res = await payAfter(rahul, id);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(booking);
    expect(await show(rahul, id)).toEqual(booking);
  });
});

describe('when a booking can be paid', () => {
  it.each(['cancelled', 'completed'])('never once it is %s', async (status) => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    await setStatus(id, status);
    const message = `This booking is ${status}, so it can't be paid.`;
    await expectRefused(id, () => startPayment(rahul, id), 409, message);
    await expectRefused(id, () => confirm(rahul, id, order), 409, message);
    await expectRefused(id, () => payAfter(rahul, id), 409, message);
  });

  it('not while it is pending and its slot has started, until it is rescheduled', async () => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    await setSlot(id, slotInDays(-1));
    await expectRefused(id, () => startPayment(rahul, id), 409, SLOT_STARTED);
    await expectRefused(id, () => confirm(rahul, id, order), 409, SLOT_STARTED);
    await expectRefused(id, () => payAfter(rahul, id), 409, SLOT_STARTED);
    await send(rahul, 'patch', `/bookings/${id}`, { scheduled_at: slotInDays(3) });
    expect((await confirm(rahul, id, order)).status).toBe(200);
  });

  it('still after its slot starts, if it is confirmed and unpaid', async () => {
    const { id } = await book(rahul, 'pay_after_service');
    await setSlot(id, slotInDays(-1));
    expect((await pay(rahul, id)).body.data).toMatchObject({ booking: { status: 'confirmed' }, payment: { status: 'succeeded' } });
  });
});

describe('GET /payments', () => {
  it('lists only payments that were made, the newest first', async () => {
    const [early, late, refunded] = [await book(rahul), await book(rahul), await book(rahul)];
    await book(rahul); // pending
    await book(rahul, 'pay_after_service');
    await cancel(rahul, (await book(rahul)).id); // cancelled without being paid
    for (const { id } of [late, early, refunded]) await pay(rahul, id);
    await cancel(rahul, refunded.id);
    // the first booking was paid last
    const paidAt = (id, time) => db.pool.query('UPDATE payments SET paid_at = ? WHERE booking_id = ?', [new Date(time), id]);
    await paidAt(early.id, '2026-12-03T10:00:00Z');
    await paidAt(late.id, '2026-12-02T10:00:00Z');
    await paidAt(refunded.id, '2026-12-01T10:00:00Z');

    const payments = await listPayments(rahul);
    expect(payments.map((p) => [p.booking_id, p.status])).toEqual([
      [early.id, 'succeeded'], [late.id, 'succeeded'], [refunded.id, 'refunded'],
    ]);
    // the same payment that its booking shows
    expect(payments[0]).toEqual((await show(rahul, early.id)).payment);
  });

  it('puts the later of two payments in the same second first', async () => {
    const [first, second] = [await book(rahul), await book(rahul)];
    for (const { id } of [first, second]) await pay(rahul, id);
    await db.pool.query('UPDATE payments SET paid_at = ?', [new Date('2026-12-01T10:00:00Z')]);
    expect((await listPayments(rahul)).map((p) => p.booking_id)).toEqual([second.id, first.id]);
  });

  it('is empty for a new user', async () => {
    expect(await listPayments(rahul)).toEqual([]);
  });
});

describe('who can pay', () => {
  it("nobody can pay, confirm or see another user's booking", async () => {
    const { id } = await book(priya);
    const order = await startOrder(priya, id);
    for (const bad of [id, id + 1000]) {
      for (const attempt of [() => startPayment(rahul, bad), () => confirm(rahul, bad, order), () => payAfter(rahul, bad)]) {
        await expectRefused(id, attempt, 404, 'Booking not found');
      }
    }
    await confirm(priya, id, order);
    expect(await listPayments(rahul)).toEqual([]);
    expect(await listPayments(priya)).toHaveLength(1);
  });

  it('every request needs a login', async () => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    for (const attempt of [() => startPayment(null, id), () => confirm(null, id, order), () => payAfter(null, id)]) {
      await expectRefused(id, attempt, 401);
    }
    expect((await send(null, 'get', '/payments')).status).toBe(401);
    await db.pool.query('DELETE FROM users WHERE id = ?', [priya.id]);
    expect((await send(priya, 'get', '/payments')).status).toBe(401); // the account was deleted
  });

  it.each([
    ['checkout-session', 'provider', { provider: 'my_bank' }],
    ['confirm', 'amount', { amount: 1 }],
    ['confirm', 'provider_payment_id', { provider_payment_id: 'pay_mine' }],
    ['confirm', 'order_id', { order_id: undefined }],
    ['confirm', 'order_id', { order_id: ['ord_1'] }],
    ['pay-after-service', 'status', { status: 'succeeded' }],
    ['checkout-session', 'booking_id', { booking_id: '1' }],
    ['confirm', 'booking_id', { booking_id: 1.5 }],
    ['pay-after-service', 'booking_id', { booking_id: undefined }],
  ])('%s refuses a wrong %s', async (path, field, changes) => {
    const { id } = await book(rahul);
    const order_id = await startOrder(rahul, id);
    const body = { booking_id: id, ...(path === 'confirm' ? { order_id } : {}), ...changes };
    const res = await expectRefused(id, () => send(rahul, 'post', `/payments/${path}`, body), 400);
    expect(Object.keys(res.body.errors)).toEqual([field]);
  });
});

describe('booking and payment change together', () => {
  // the second change fails, after the first one has run
  function failOnSecondChange() {
    const getConnection = db.pool.getConnection.bind(db.pool);
    let changes = 0;
    vi.spyOn(db.pool, 'getConnection').mockImplementationOnce(async () => {
      const connection = await getConnection();
      const execute = connection.execute; // on the connection's class, so deleting ours below brings it back
      connection.execute = (sql, values) => {
        if (/^UPDATE/.test(sql) && (changes += 1) === 2) {
          delete connection.execute;
          throw new Error('Connection lost');
        }
        return execute.call(connection, sql, values);
      };
      return connection;
    });
    return () => changes;
  }

  it('or not at all, when a step fails halfway', async () => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    for (const attempt of [() => confirm(rahul, id, order), () => payAfter(rahul, id)]) {
      const countChanges = failOnSecondChange();
      await expectRefused(id, attempt, 500);
      expect(countChanges()).toBe(2); // so the first one had run
    }
    expect((await confirm(rahul, id, order)).status).toBe(200); // and it can be tried again
  });
});

describe('at the same moment', () => {
  const ROUNDS = [1, 2, 3, 4];

  // starts them in turn first and second, and returns the answers in the order given
  async function sendTogether(round, requests) {
    const order = round % 2 ? [0, 1] : [1, 0];
    const answers = [];
    await Promise.all(order.map(async (i) => { answers[i] = await requests[i](); }));
    return answers;
  }

  it.each(ROUNDS)('two payments give one payment (round %i)', async (round) => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    const [a, b] = await sendTogether(round, [() => confirm(rahul, id, order), () => confirm(rahul, id, order)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    expect(await listPayments(rahul)).toEqual([a.body.data.payment]);
  });

  it.each(ROUNDS)('paying and cancelling end cancelled, with any payment refunded (round %i)', async (round) => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    const [paid, cancelled] = await sendTogether(round, [() => confirm(rahul, id, order), () => cancel(rahul, id)]);
    expect(cancelled.status).toBe(200);
    expect([200, 409]).toContain(paid.status);
    expect(await show(rahul, id)).toMatchObject({
      status: 'cancelled', payment: { status: paid.status === 200 ? 'refunded' : 'cancelled' },
    });
  });

  it.each(ROUNDS)('paying online and choosing pay after service leave it paid (round %i)', async (round) => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    const answers = await sendTogether(round, [() => confirm(rahul, id, order), () => payAfter(rahul, id)]);
    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect(await show(rahul, id)).toMatchObject({ status: 'confirmed', payment: { status: 'succeeded', provider: 'simulated_card' } });
  });

  // the same, but with the order fixed: each request arrives while another change is not finished yet
  async function whileUnfinished(id, change, request) {
    const other = await db.pool.getConnection();
    try {
      await other.beginTransaction();
      await other.query('SELECT id FROM bookings WHERE id = ? FOR UPDATE', [id]);
      await change(other);
      let isDone = false;
      const waiting = request().then((res) => { isDone = true; return res; });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(isDone).toBe(false);
      await other.commit();
      return await waiting;
    } finally {
      await other.rollback();
      other.release();
    }
  }

  it('paying waits for a cancel that is still running, then is refused', async () => {
    const { id } = await book(rahul);
    const order = await startOrder(rahul, id);
    const res = await whileUnfinished(id, async (other) => {
      await other.query("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [id]);
      await other.query("UPDATE payments SET status = 'cancelled' WHERE booking_id = ?", [id]);
    }, () => confirm(rahul, id, order));
    expect(res.status).toBe(409);
    expect(await show(rahul, id)).toMatchObject({ status: 'cancelled', payment: { status: 'cancelled' } });
  });

  it('cancelling waits for a payment that is still running, then refunds it', async () => {
    const { id } = await book(rahul);
    const res = await whileUnfinished(id, async (other) => {
      await other.query("UPDATE payments SET status = 'succeeded', provider = 'simulated_card', paid_at = ? WHERE booking_id = ?", [new Date(), id]);
      await other.query("UPDATE bookings SET status = 'confirmed' WHERE id = ?", [id]);
    }, () => cancel(rahul, id));
    expect(res.body.data).toMatchObject({ status: 'cancelled', payment: { status: 'refunded' } });
  });
});
