import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { SERVICES } from '../../src/data/servicesData.js';
import { TIME_SLOTS } from '../../src/lib/constants.js';
import { addDays, slotToISO, toDateKey } from '../../src/lib/dates.js';
import { createApp } from '../src/app.js';
import { createToken } from '../src/tokens.js';
import { useTestDatabase } from './database.js';

const SECRET = 'only-used-by-these-tests-0123456789';
const OFFICE = {
  label: 'Office', line1: '7 Lake View', line2: 'Floor 3', city: 'Pune', state: 'Maharashtra', postal_code: '411001', country: 'India',
};
const ISO_TIME = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
const slotInDays = (days, slot = 1) => slotToISO(toDateKey(addDays(new Date(), days)), TIME_SLOTS[slot]);

const TAP = { service_id: 'tap-leaking', bhk: null, quantity: 1 };
const CART = {
  cart_items: [
    { serviceId: 'full-home-cleaning', bhk: '3BHK', quantity: 1 },
    { serviceId: 'sofa-cleaning', bhk: null, quantity: 5 },
    { serviceId: 'tap-leaking', bhk: null, quantity: 1 },
  ],
};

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

// a user with one saved address
async function addUser(email) {
  const [{ insertId: id }] = await db.pool.query('INSERT INTO users SET ?', [
    { full_name: 'Test', email, password_hash: 'x'.repeat(60), created_at: new Date() },
  ]);
  const user = { id, token: createToken(id, SECRET) };
  user.address = (await send(user, 'post', '/addresses', { ...OFFICE, label: 'Home' })).body.data;
  return user;
}

function send(user, method, path, body) {
  const req = request(app)[method](path);
  if (user) req.set('Authorization', `Bearer ${user.token}`);
  return req.send(body);
}

// what the pages send, with a new request_id each time. A field set to undefined is left out.
const bookingBody = (user, changes) => ({
  request_id: randomUUID(), ...TAP, address_id: user.address.id, scheduled_at: slotInDays(2), notes: '',
  payment_method: 'pay_after_service', ...changes,
});
const withoutTap = { service_id: undefined, bhk: undefined, quantity: undefined };
const book = (user, changes) => send(user, 'post', '/bookings', bookingBody(user, changes));
const bookId = async (user, changes) => (await book(user, changes)).body.data.id;
const show = (user, id) => send(user, 'get', `/bookings/${id}`);
const list = async (user, query = '') => (await send(user, 'get', `/bookings${query}`)).body.data;

async function countRows() {
  const counts = {};
  for (const table of ['addresses', 'bookings', 'booking_items', 'payments']) {
    const [[{ total }]] = await db.pool.query('SELECT COUNT(*) AS total FROM ??', [table]);
    counts[table] = total;
  }
  return counts;
}

function expectNotFound(res, message = 'Booking not found') {
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ message, errors: null });
}

// refused with this status, and nothing in the database changed
async function expectRefused(send, status, message = expect.any(String)) {
  const before = await countRows();
  const res = await send();
  expect(res.status).toBe(status);
  expect(res.body.message).toEqual(message);
  expect(await countRows()).toEqual(before);
  return res;
}

// the nth statement that changes something fails, after the ones before it have run
function failOnChange(nth) {
  const getConnection = db.pool.getConnection.bind(db.pool);
  let changes = 0;
  vi.spyOn(db.pool, 'getConnection').mockImplementationOnce(async () => {
    const connection = await getConnection();
    const execute = connection.execute; // on the connection's class, so deleting ours below brings it back
    connection.execute = (sql, values) => {
      if (/^(INSERT|UPDATE|DELETE)/.test(sql) && (changes += 1) === nth) {
        delete connection.execute;
        throw new Error('Connection lost');
      }
      return execute.call(connection, sql, values);
    };
    return connection;
  });
  return () => changes;
}

describe('POST /bookings', () => {
  it('returns the booking in the shape the pages use, and so does reading it', async () => {
    const scheduled_at = slotInDays(2);
    const res = await book(rahul, { scheduled_at, notes: ' Ring twice ' });
    expect(res.status).toBe(201);
    const id = res.body.data.id;
    // toEqual, so user_id, request_id or request_hash would fail it
    expect(res.body).toEqual({
      data: {
        id, status: 'confirmed', scheduled_at, notes: 'Ring twice', created_at: ISO_TIME,
        service_id: 'tap-leaking', service: SERVICES.find((s) => s.id === 'tap-leaking'), bhk: null, quantity: 1,
        address_snapshot: rahul.address,
        subtotal: 129, tax_amount: 6, platform_fee: 49, total_amount: 184,
        payment: {
          id: expect.any(Number), booking_id: id, provider: 'pay_after_service', provider_payment_id: null,
          amount: 184, currency: 'INR', status: 'pending', created_at: ISO_TIME, paid_at: null,
        },
      },
    });
    expect((await show(rahul, id)).body).toEqual(res.body);
    expect(await list(rahul)).toEqual([res.body.data]);
  });

  it('stays pending when it will be paid online', async () => {
    const { data } = (await book(rahul, { payment_method: 'online' })).body;
    expect(data).toMatchObject({ status: 'pending', payment: { provider: null, status: 'pending', paid_at: null } });
  });

  it('a cart keeps every service, in order, under the first one\'s name', async () => {
    const { data } = (await book(rahul, { ...withoutTap, ...CART })).body;
    expect(data).toMatchObject({ service_id: 'full-home-cleaning', bhk: '3BHK', quantity: 1, subtotal: 4999 + 1245 + 129 });
    expect(data.service.name).toBe('Full home cleaning (+2 more)');
    expect(data.service.cart_items.map(({ serviceId, bhk, quantity, price }) => [serviceId, bhk, quantity, price])).toEqual([
      ['full-home-cleaning', '3BHK', 1, 4999], ['sofa-cleaning', null, 5, 1245], ['tap-leaking', null, 1, 129],
    ]);
  });

  it('saves a new address with the booking', async () => {
    const { data } = (await book(rahul, { address_id: undefined, custom_address: OFFICE })).body;
    const { data: addresses } = (await send(rahul, 'get', '/addresses')).body;
    expect(addresses.map((a) => [a.label, a.is_default])).toEqual([['Home', true], ['Office', false]]);
    expect(data.address_snapshot).toEqual(addresses[1]);
  });

  it('keeps the address as it was, after it is changed or deleted', async () => {
    const id = await bookId(rahul);
    await send(rahul, 'patch', `/addresses/${rahul.address.id}`, { line1: 'Somewhere else' });
    expect((await show(rahul, id)).body.data.address_snapshot).toEqual(rahul.address);
    await send(rahul, 'delete', `/addresses/${rahul.address.id}`);
    expect((await show(rahul, id)).body.data.address_snapshot).toEqual(rahul.address);
  });
});

describe('prices are the same as in the mock', () => {
  let mock;

  beforeEach(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    const { handleMockRequest } = await import('../../src/lib/mock/handleMockRequest.js');
    mock = (path, body) => handleMockRequest(path, { method: 'POST', body: JSON.stringify(body) }).data;
    mock('/auth/login', { email: 'rahul.sharma@example.com', password: 'demopassword' });
  });

  afterEach(() => vi.unstubAllGlobals());

  const single = (service_id, bhk = null, quantity = 1) => ({ service_id, bhk, quantity });
  const cart = (...items) => ({ ...withoutTap, cart_items: items.map(([serviceId, bhk, quantity]) => ({ serviceId, bhk, quantity })) });
  const firstOf = (kind) => SERVICES.find((s) => s.pricing.kind === kind).id;

  it.each([
    ['fixed', single(firstOf('fixed'))],
    ['per size', single('full-home-cleaning', '4BHK+')],
    ['per unit', single('sofa-cleaning', null, 7)],
    ['per unit with a minimum charge', single('carpet-cleaning', null, 10)],
    ['visit charge', single(firstOf('inspection'))],
    ['quote', single(firstOf('quote'))],
    ['mixed cart', cart(['full-home-cleaning', '1BHK', 1], ['sofa-cleaning', null, 3], [firstOf('inspection'), null, 1], [firstOf('quote'), null, 1])],
    ['cart with one service', cart(['full-home-cleaning', '2BHK', 1])],
  ])('%s', async (_name, choice) => {
    for (const payment_method of ['online', 'pay_after_service']) {
      const body = bookingBody(rahul, { ...choice, payment_method });
      const res = await send(rahul, 'post', '/bookings', body);
      expect(res.status).toBe(201);
      const expected = mock('/bookings', { ...body, address_id: 1 });
      for (const field of ['service_id', 'service', 'bhk', 'quantity', 'subtotal', 'tax_amount', 'platform_fee', 'total_amount', 'status', 'scheduled_at']) {
        expect([field, res.body.data[field]]).toEqual([field, expected[field]]);
      }
      const { provider, amount, currency, status } = expected.payment;
      expect(res.body.data.payment).toMatchObject({ provider, amount, currency, status });
    }
  });

  it('covers every pricing type in the catalogue', () => {
    expect(new Set(SERVICES.map((s) => s.pricing.kind))).toEqual(new Set(['fixed', 'per_bhk', 'per_unit', 'inspection', 'quote']));
  });
});

describe('a refused booking saves nothing', () => {
  it.each([
    ['a size the service has no price for', { service_id: 'move-in-cleaning', bhk: '4BHK+' }],
    ['a size written differently', { service_id: 'full-home-cleaning', bhk: '3' }],
    ['no size where one is needed', { service_id: 'full-home-cleaning' }],
    ['a size where there are none', { bhk: '2BHK' }],
    ['more than one of a fixed price service', { quantity: 2 }],
    ['fewer than the minimum', { service_id: 'sofa-cleaning', quantity: 2 }],
    ['one wrong service in a cart', { ...withoutTap, cart_items: [...CART.cart_items, { serviceId: 'sofa-cleaning', bhk: null, quantity: 1 }] }],
  ])('%s', async (_name, changes) => {
    await expectRefused(() => book(rahul, { address_id: undefined, custom_address: OFFICE, ...changes }), 400, expect.stringMatching(/can't be booked/));
  });

  it.each([
    ['price', { price: 1 }], ['total_amount', { total_amount: 1 }], ['status', { status: 'confirmed' }], ['user_id', { user_id: 1 }],
    ['cart_items.0', { ...withoutTap, cart_items: [{ serviceId: 'tap-leaking', bhk: null, quantity: 1, price: 1 }] }],
    ['cart_items.0', { ...withoutTap, cart_items: [{ serviceId: 'tap-leaking', bhk: null, quantity: 1, name: 'Free' }] }],
    ['custom_address', { address_id: undefined, custom_address: { ...OFFICE, user_id: 1 } }],
    ['custom_address.postal_code', { address_id: undefined, custom_address: { ...OFFICE, postal_code: '41100' } }],
    ['request_id', { request_id: undefined }], ['request_id', { request_id: 'abc' }],
    ['service_id', withoutTap], ['service_id', CART], ['service_id', { service_id: 5 }],
    ['quantity', { quantity: undefined }], ['quantity', { bhk: undefined }], ['quantity', { ...CART, service_id: undefined, bhk: undefined }],
    ['quantity', { quantity: 0 }], ['quantity', { quantity: 1.5 }], ['quantity', { quantity: '1' }],
    ['quantity', { service_id: 'sofa-cleaning', quantity: 10_001 }],
    ['cart_items', { ...withoutTap, cart_items: [] }],
    ['cart_items', { ...withoutTap, cart_items: Array(31).fill(CART.cart_items[2]) }],
    ['address_id', { address_id: undefined }], ['address_id', { custom_address: OFFICE }], ['address_id', { address_id: '1' }],
    ['scheduled_at', { scheduled_at: undefined }], ['scheduled_at', { scheduled_at: 5 }],
    ['notes', { notes: 'x'.repeat(1001) }], ['payment_method', { payment_method: 'cash' }], ['payment_method', { payment_method: undefined }],
  ])('a problem with %s in %j', async (field, changes) => {
    const { body } = await expectRefused(() => book(rahul, changes), 400);
    // an unknown field inside the cart or address is named without its path
    const names = Object.keys(body.errors);
    expect(names).toEqual([['price', 'name', 'user_id'].includes(names[0]) ? names[0] : field]);
  });

  it('accepts the most it allows', async () => {
    const most = { ...withoutTap, cart_items: Array(30).fill({ serviceId: 'carpet-cleaning', bhk: null, quantity: 10_000 }) };
    const res = await book(rahul, { ...most, notes: 'अ'.repeat(1000), scheduled_at: slotInDays(90, 5) });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ subtotal: 30 * 10_000 * 30, notes: 'अ'.repeat(1000) });
  });

  it.each([
    ['in the past', slotInDays(-1), 'That time has already passed. Please choose a later one.'],
    ['more than 90 days ahead', slotInDays(91), 'Please choose a date within the next 90 days.'],
    ['between slots', slotInDays(2).replace('04:30', '05:00'), 'Please choose one of the arrival slots.'],
    ['on no real day', '2027-02-31T04:30:00.000Z', 'Please choose a valid date and time.'],
  ])('a visit %s, with no new address either', async (_name, scheduled_at, message) => {
    await expectRefused(() => book(rahul, { scheduled_at, address_id: undefined, custom_address: OFFICE }), 400, message);
  });

  it('an unknown service', async () => {
    await expectRefused(() => book(rahul, { service_id: 'nope' }), 404, 'Service not found');
  });

  it("another user's address, or a missing one", async () => {
    await expectRefused(() => book(rahul, { address_id: priya.address.id }), 404, 'Address not found');
    await expectRefused(() => book(rahul, { address_id: priya.address.id + 1000 }), 404, 'Address not found');
  });

  // new address, booking, items, payment
  it.each([1, 2, 3, 4])('when step %i of 4 fails', async (step) => {
    const countChanges = failOnChange(step);
    await expectRefused(() => book(rahul, { address_id: undefined, custom_address: OFFICE }), 500);
    expect(countChanges()).toBe(step); // so the steps before it did run
  });
});

describe('GET /bookings', () => {
  it('lists the newest first, and can show one status only', async () => {
    const first = await bookId(rahul, { scheduled_at: slotInDays(9) });
    const second = await bookId(rahul, { ...withoutTap, ...CART, payment_method: 'online' });
    const third = await bookId(rahul, { scheduled_at: slotInDays(5) });
    const ids = async (query) => (await list(rahul, query)).map((b) => b.id);
    expect(await ids()).toEqual([third, second, first]);
    expect(await ids('?status=confirmed')).toEqual([third, first]);
    expect(await ids('?status=pending')).toEqual([second]);
    expect(await ids('?status=cancelled')).toEqual([]);
    // each booking has its own services
    expect((await list(rahul)).map((b) => b.service.cart_items?.length)).toEqual([undefined, 3, undefined]);
  });

  it.each(['?status=paid', '?status=', '?user_id=1', '?status=pending&status=confirmed'])('refuses %s', async (query) => {
    expect((await send(rahul, 'get', `/bookings${query}`)).status).toBe(400);
  });

  it('still shows a booking whose status changes while the list is loading', async () => {
    const id = await bookId(rahul, { ...withoutTap, ...CART, payment_method: 'online' });
    const execute = db.pool.execute.bind(db.pool);
    vi.spyOn(db.pool, 'execute').mockImplementationOnce(async (...query) => {
      const result = await execute(...query);
      await db.pool.query("UPDATE bookings SET status = 'confirmed' WHERE id = ?", [id]);
      return result;
    });
    const res = await send(rahul, 'get', '/bookings?status=pending');
    expect(res.status).toBe(200);
    expect(res.body.data.map((b) => [b.id, b.service.cart_items.length])).toEqual([[id, 3]]);
  });

  it('runs as many queries for five bookings as for one', async () => {
    const countQueries = async () => {
      const execute = vi.spyOn(db.pool, 'execute');
      await list(rahul);
      const total = execute.mock.calls.length;
      execute.mockRestore();
      return total;
    };
    await book(rahul);
    const forOne = await countQueries();
    for (let i = 0; i < 4; i += 1) await book(rahul);
    expect(await list(rahul)).toHaveLength(5);
    expect(await countQueries()).toBe(forOne);
  });
});

describe('who can use a booking', () => {
  it("one user can't see another's", async () => {
    const id = await bookId(priya, { ...withoutTap, ...CART });
    expect(await list(rahul)).toEqual([]);
    expectNotFound(await show(rahul, id));
    await book(rahul);
    expect(await list(rahul)).toHaveLength(1);
    expect((await list(priya)).map((b) => b.id)).toEqual([id]);
  });

  it('a missing booking, or an id that is not a number, gets 404', async () => {
    const id = await bookId(rahul);
    for (const bad of [id + 1000, `${id}abc`, `0${id}`, '0', '-1', 'SE-26K701', '9'.repeat(30)]) expectNotFound(await show(rahul, bad));
  });

  it('every request needs a login', async () => {
    const id = await bookId(rahul);
    const askAll = (user) => Promise.all([
      send(user, 'get', '/bookings'), show(user, id), send(user, 'post', '/bookings', bookingBody(rahul)),
    ]);
    expect((await askAll(null)).map((res) => res.status)).toEqual([401, 401, 401]);
    // the token still works, but the user is gone
    const gone = { token: createToken(rahul.id + 1000, SECRET) };
    expect((await askAll(gone)).map((res) => res.status)).toEqual([401, 404, 401]);
  });
});

describe('bookings at the same moment', () => {
  // several rounds, as a race doesn't show every time
  it.each([1, 2, 3])('two different ones both succeed (round %i)', async () => {
    const address = { address_id: undefined, custom_address: { ...OFFICE, is_default: true } };
    const res = await Promise.all([book(rahul, address), book(rahul, { ...address, service_id: 'full-home-cleaning', bhk: '2BHK' })]);
    expect(res.map((r) => r.status)).toEqual([201, 201]);
    expect(await list(rahul)).toHaveLength(2);
    const { data: addresses } = (await send(rahul, 'get', '/addresses')).body;
    expect(addresses).toHaveLength(3);
    expect(addresses.filter((a) => a.is_default)).toHaveLength(1);
  });
});

describe('a request that is sent again', () => {
  const again = (user, body) => send(user, 'post', '/bookings', body);
  const sameAsFirst = (res, first) => {
    expect(res.status).toBe(200);
    expect(res.body).toEqual(first.body);
  };

  it.each([
    ['a saved address', {}],
    ['a new address', { address_id: undefined, custom_address: OFFICE }],
    ['a cart', { ...withoutTap, ...CART, payment_method: 'online' }],
  ])('returns the first booking, with %s', async (_name, changes) => {
    const body = bookingBody(rahul, changes);
    const first = await again(rahul, body);
    expect(first.status).toBe(201);
    const before = await countRows();
    sameAsFirst(await again(rahul, body), first);
    expect(await countRows()).toEqual(before);
  });

  it('compares what was asked for, not how it was written', async () => {
    const body = bookingBody(rahul, { ...withoutTap, ...CART, address_id: undefined, custom_address: OFFICE });
    const first = await again(rahul, body);
    const backwards = (value) => {
      if (Array.isArray(value)) return value.map(backwards); // the order of the services stays
      if (value === null || typeof value !== 'object') return value;
      return Object.fromEntries(Object.entries(value).reverse().map(([key, inner]) => [key, backwards(inner)]));
    };
    sameAsFirst(await again(rahul, backwards(body)), first);
    sameAsFirst(await again(rahul, { ...body, notes: '  ' }), first);
    sameAsFirst(await again(rahul, { ...body, notes: undefined }), first);
  });

  it('still works after the slot has started and the address is deleted', async () => {
    const body = bookingBody(rahul);
    const first = await again(rahul, body);
    await send(rahul, 'delete', `/addresses/${rahul.address.id}`);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(slotInDays(3)) });
    try {
      const later = { ...rahul, token: createToken(rahul.id, SECRET) };
      expect((await book(later, { scheduled_at: body.scheduled_at })).status).toBe(400); // too late for a new one
      sameAsFirst(await again(later, body), first);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['service', { service_id: 'fan-repair' }], ['quantity', { service_id: 'sofa-cleaning', quantity: 6 }],
    ['slot', { scheduled_at: slotInDays(3) }], ['notes', { notes: 'Ring twice' }],
    ['payment method', { payment_method: 'online' }], ['address', { address_id: undefined, custom_address: OFFICE }],
    // refused as already used, before anything else is checked
    ['slot, to one that has passed', { scheduled_at: slotInDays(-1) }],
  ])('gets 409 with a different %s', async (_name, changes) => {
    const body = bookingBody(rahul, { service_id: 'sofa-cleaning', quantity: 5 });
    await again(rahul, body);
    await expectRefused(() => again(rahul, { ...body, ...changes }), 409, 'A booking was already made from this page. Check My Bookings.');
  });

  it('can be used after it was refused', async () => {
    const body = bookingBody(rahul);
    await expectRefused(() => again(rahul, { ...body, bhk: '2BHK' }), 400);
    await expectRefused(() => again(rahul, { ...body, scheduled_at: slotInDays(-1) }), 400);
    await expectRefused(() => again(rahul, { ...body, address_id: priya.address.id }), 404);
    failOnChange(3); // the payment, when the booking and its items are in
    await expectRefused(() => again(rahul, body), 500);
    expect((await again(rahul, body)).status).toBe(201);
  });

  it("never returns another user's booking", async () => {
    const first = await book(priya);
    const { request_id } = (await db.pool.query('SELECT request_id FROM bookings'))[0][0];
    const res = await book(rahul, { request_id });
    expect(res.status).toBe(201);
    expect(res.body.data.id).not.toBe(first.body.data.id);
  });

  it.each([1, 2, 3])('books once when several arrive at the same moment (round %i)', async () => {
    const body = bookingBody(rahul, { address_id: undefined, custom_address: OFFICE });
    const res = await Promise.all(Array.from({ length: 4 }, () => again(rahul, body)));
    expect(res.map((r) => r.status).sort()).toEqual([200, 200, 200, 201]);
    expect(new Set(res.map((r) => r.body.data.id)).size).toBe(1);
    expect(await countRows()).toEqual({ addresses: 3, bookings: 1, booking_items: 1, payments: 1 });
  });
});

describe('PATCH /bookings/:id', () => {
  const patch = (user, id, body) => send(user, 'patch', `/bookings/${id}`, body);
  const cancel = (user, id) => patch(user, id, { status: 'cancelled' });
  const setSlot = (id, slot) => db.pool.query('UPDATE bookings SET scheduled_at = ? WHERE id = ?', [new Date(slot), id]);
  const setStatus = (id, status) => db.pool.query('UPDATE bookings SET status = ? WHERE id = ?', [status, id]);
  const markPaid = (id) =>
    db.pool.query("UPDATE payments SET status = 'succeeded', provider = 'simulated_card', paid_at = ? WHERE booking_id = ?", [new Date(), id]);

  // refused with this status, and the booking is as it was
  async function expectUnchanged(id, body, status, message = expect.any(String)) {
    const before = (await show(rahul, id)).body;
    const res = await patch(rahul, id, body);
    expect(res.status).toBe(status);
    expect(res.body.message).toEqual(message);
    expect((await show(rahul, id)).body).toEqual(before);
    return res;
  }

  it.each(['online', 'pay_after_service'])('moves a booking to another slot (%s)', async (payment_method) => {
    const { data: before } = (await book(rahul, { payment_method })).body;
    const scheduled_at = slotInDays(90, 5);
    const res = await patch(rahul, before.id, { scheduled_at });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { ...before, scheduled_at } });
    expect((await show(rahul, before.id)).body).toEqual(res.body);
  });

  it('cancels a booking that was not paid, and its payment', async () => {
    for (const payment_method of ['online', 'pay_after_service']) {
      const { data: before } = (await book(rahul, { payment_method })).body;
      const res = await cancel(rahul, before.id);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: { ...before, status: 'cancelled', payment: { ...before.payment, status: 'cancelled' } } });
      expect((await show(rahul, before.id)).body).toEqual(res.body);
    }
  });

  it('refunds a booking that was paid, and leaves other bookings alone', async () => {
    const other = await bookId(rahul);
    const id = await bookId(rahul);
    await markPaid(id);
    await markPaid(other);
    expect((await cancel(rahul, id)).body.data).toMatchObject({ status: 'cancelled', payment: { status: 'refunded', amount: 184, paid_at: ISO_TIME } });
    expect((await show(rahul, other)).body.data).toMatchObject({ status: 'confirmed', payment: { status: 'succeeded' } });
  });

  it('cancelling twice changes nothing more', async () => {
    const id = await bookId(rahul);
    await markPaid(id);
    const first = await cancel(rahul, id);
    const second = await cancel(rahul, id);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
  });

  it('is refused for a booking that is over', async () => {
    const id = await bookId(rahul);
    await setStatus(id, 'completed');
    await expectUnchanged(id, { status: 'cancelled' }, 409, "A completed booking can't be changed to cancelled.");
    await expectUnchanged(id, { scheduled_at: slotInDays(3) }, 409, "This booking is completed, so it can't be rescheduled.");
    await setStatus(id, 'cancelled');
    await expectUnchanged(id, { scheduled_at: slotInDays(3) }, 409, "This booking is cancelled, so it can't be rescheduled.");
  });

  it('is refused once a confirmed visit has started', async () => {
    const id = await bookId(rahul);
    await setSlot(id, slotInDays(-1));
    const message = "This visit's slot has already started, so it can't be cancelled or rescheduled.";
    await expectUnchanged(id, { status: 'cancelled' }, 409, message);
    await expectUnchanged(id, { scheduled_at: slotInDays(3) }, 409, message);
  });

  it('still works for a pending booking whose slot has started', async () => {
    const id = await bookId(rahul, { payment_method: 'online' });
    await setSlot(id, slotInDays(-1));
    expect((await patch(rahul, id, { scheduled_at: slotInDays(3) })).status).toBe(200);
    await setSlot(id, slotInDays(-1));
    expect((await cancel(rahul, id)).status).toBe(200);
  });

  it.each([
    [slotInDays(-1), 'That time has already passed. Please choose a later one.'],
    [slotInDays(91), 'Please choose a date within the next 90 days.'],
    [slotInDays(2).replace('04:30', '05:00'), 'Please choose one of the arrival slots.'],
    ['tomorrow', 'Please choose a valid date and time.'],
    [null, 'Please choose a valid date and time.'],
  ])('is refused for the time %s', async (scheduled_at, message) => {
    await expectUnchanged(await bookId(rahul), { scheduled_at }, 400, message);
  });

  it.each([
    ['request', {}], ['request', { status: 'cancelled', scheduled_at: slotInDays(3) }],
    ['status', { status: 'confirmed' }], ['status', { status: 'completed' }], ['status', { status: null }],
    ['notes', { status: 'cancelled', notes: 'x' }], ['total_amount', { scheduled_at: slotInDays(3), total_amount: 1 }], ['user_id', { user_id: 1 }],
  ])('needs exactly one change it knows: %s in %j', async (field, body) => {
    const res = await expectUnchanged(await bookId(rahul), body, 400);
    expect(Object.keys(res.body.errors)).toEqual([field]);
  });

  it("can't reach another user's booking, a missing one, or go without a login", async () => {
    const id = await bookId(priya);
    const before = (await show(priya, id)).body;
    for (const body of [{ status: 'cancelled' }, { scheduled_at: slotInDays(3) }]) {
      for (const bad of [id, id + 1000, `${id}abc`, 'SE-26K701']) expectNotFound(await patch(rahul, bad, body));
      expect((await patch(null, id, body)).status).toBe(401);
    }
    expect((await show(priya, id)).body).toEqual(before);
  });

  it('cancels nothing when the payment cannot be changed', async () => {
    const id = await bookId(rahul);
    await markPaid(id);
    const countChanges = failOnChange(2);
    await expectUnchanged(id, { status: 'cancelled' }, 500);
    expect(countChanges()).toBe(2); // so the booking was changed first
  });

  it.each([1, 2, 3, 4])('cancelling and rescheduling at the same moment leaves a cancelled booking (round %i)', async (round) => {
    const { data: before } = (await book(rahul)).body;
    const scheduled_at = slotInDays(5);
    const requests = [() => cancel(rahul, before.id), () => patch(rahul, before.id, { scheduled_at })];
    const res = await Promise.all((round % 2 ? requests : requests.reverse()).map((start) => start()));
    const [cancelled, moved] = round % 2 ? res : res.reverse();
    expect(cancelled.status).toBe(200);
    expect([200, 409]).toContain(moved.status);
    expect((await show(rahul, before.id)).body.data).toMatchObject({
      status: 'cancelled', payment: { status: 'cancelled' }, scheduled_at: moved.status === 200 ? scheduled_at : before.scheduled_at,
    });
  });

  // the same, but with the order fixed: the reschedule arrives while a cancel is not finished yet
  it('rescheduling waits for a cancel that is still running, then is refused', async () => {
    const { data: before } = (await book(rahul)).body;
    const other = await db.pool.getConnection();
    try {
      await other.beginTransaction();
      await other.query("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [before.id]);
      let isDone = false;
      const moving = patch(rahul, before.id, { scheduled_at: slotInDays(5) }).then((res) => { isDone = true; return res; });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(isDone).toBe(false);
      await other.commit();
      expect((await moving).status).toBe(409);
    } finally {
      await other.rollback();
      other.release();
    }
    expect((await show(rahul, before.id)).body.data).toMatchObject({ status: 'cancelled', scheduled_at: before.scheduled_at });
  });
});
