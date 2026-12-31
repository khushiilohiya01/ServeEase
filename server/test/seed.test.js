import { fork } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { TIME_SLOTS } from '../../src/lib/constants.js';
import { slotToISO, toDateKey } from '../../src/lib/dates.js';
import { addDemoData, DEMO_USER } from '../db/demoData.js';
import { TABLES } from '../db/tables.js';
import { createApp } from '../src/app.js';
import { useTestDatabase } from './database.js';

const db = useTestDatabase();
const NOW = new Date('2026-12-31T20:15:30Z'); // already 1 January in India

afterEach(() => vi.restoreAllMocks());

async function readEverything() {
  const all = {};
  for (const table of TABLES) [all[table]] = await db.pool.query('SELECT * FROM ??', [table]);
  return all;
}

const isEmpty = (all) => TABLES.every((table) => all[table].length === 0);

async function logIn() {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const app = createApp({ corsOrigins: [], jwtSecret: 'only-used-by-these-tests-0123456789', pool: db.pool });
  const { body: { data: { token } } } = await request(app).post('/auth/login').send({ email: DEMO_USER.email, password: DEMO_USER.password });
  const auth = (req) => req.set('Authorization', `Bearer ${token}`);
  return {
    get: async (path) => (await auth(request(app).get(path))).body.data,
    cancel: (id) => auth(request(app).patch(`/bookings/${id}`)).send({ status: 'cancelled' }),
  };
}

describe('the demo data', () => {
  it('can be used through the API', async () => {
    expect(await addDemoData(db.pool)).toBe(true);
    const demo = await logIn();
    expect((await demo.get('/addresses')).map((a) => [a.label, a.is_default])).toEqual([['Home', true], ['Office', false]]);

    const bookings = await demo.get('/bookings');
    expect(bookings.map((b) => [b.service.name, b.status, b.total_amount, b.payment.provider, b.payment.status])).toEqual([
      ['Sofa cleaning (+1 more)', 'confirmed', expect.any(Number), 'pay_after_service', 'pending'],
      ['Full home cleaning', 'confirmed', 4248, 'simulated_card', 'succeeded'],
      ['Tap leaking', 'completed', 184, 'simulated_card', 'succeeded'],
    ]);
    const [, upcoming, done] = bookings;
    expect((await demo.get('/payments')).map((p) => p.booking_id)).toEqual([upcoming.id, done.id]);

    const res = await demo.cancel(upcoming.id);
    expect(res.body.data).toMatchObject({ status: 'cancelled', payment: { status: 'refunded' } });
  });

  it('has visits at real slots, worked out from today in India and saved in UTC', async () => {
    await addDemoData(db.pool, NOW);
    const [rows] = await db.pool.query('SELECT CAST(scheduled_at AS CHAR) AS saved, status, scheduled_at, created_at FROM bookings ORDER BY id DESC');
    expect(rows.map((row) => [row.saved, row.status])).toEqual([
      ['2027-01-07 08:30:00', 'confirmed'], // 2 pm in India
      ['2027-01-04 04:30:00', 'confirmed'], // 10 am in India
      ['2026-12-25 08:30:00', 'completed'],
    ]);
    for (const { scheduled_at, created_at } of rows) {
      const day = toDateKey(scheduled_at);
      expect(TIME_SLOTS.map((slot) => slotToISO(day, slot))).toContain(scheduled_at.toISOString());
      expect(created_at < scheduled_at && created_at < NOW).toBe(true);
    }
  });

  it('is paid after it was booked and before the visit', async () => {
    await addDemoData(db.pool);
    const { bookings, payments } = await readEverything();
    for (const { id, created_at, scheduled_at } of bookings) {
      const { paid_at } = payments.find((p) => p.booking_id === id);
      if (paid_at) expect(created_at < paid_at && paid_at < scheduled_at && paid_at < new Date()).toBe(true);
    }
  });

  it('changes nothing when the demo email is already used', async () => {
    await db.pool.query('INSERT INTO users SET ?', [
      { full_name: 'Someone', email: DEMO_USER.email.toUpperCase(), password_hash: 'x'.repeat(60), created_at: NOW },
    ]);
    const before = await readEverything();
    expect(await addDemoData(db.pool)).toBe(false);
    expect(await readEverything()).toEqual(before);
  });

  it('leaves other users alone, and only ever reads and inserts', async () => {
    await db.pool.query('INSERT INTO users SET ?', [
      { full_name: 'Someone', email: 'someone@example.com', password_hash: 'x'.repeat(60), created_at: NOW },
    ]);
    const { users: [someone] } = await readEverything();
    const connection = await db.pool.getConnection();
    connection.release();
    const query = vi.spyOn(Object.getPrototypeOf(connection), 'query');
    const execute = vi.spyOn(Object.getPrototypeOf(connection), 'execute');
    await addDemoData(db.pool);
    const statements = [...query.mock.calls, ...execute.mock.calls].map(([sql]) => sql.split(' ')[0]);
    expect(statements).toContain('INSERT');
    expect(new Set(statements)).toEqual(new Set(['SELECT', 'INSERT']));
    expect((await readEverything()).users[0]).toEqual(someone);
  });

  it('is added completely or not at all', async () => {
    const getConnection = db.pool.getConnection.bind(db.pool);
    let inserted = 0;
    vi.spyOn(db.pool, 'getConnection').mockImplementationOnce(async () => {
      const connection = await getConnection();
      const query = connection.query;
      connection.query = (sql, values) => {
        if (values?.[0] === 'payments') {
          delete connection.query;
          throw new Error('Connection lost');
        }
        if (sql.startsWith('INSERT')) inserted += 1;
        return query.call(connection, sql, values);
      };
      return connection;
    });
    await expect(addDemoData(db.pool)).rejects.toThrow('Connection lost');
    expect(inserted).toBeGreaterThan(3);
    expect(isEmpty(await readEverything())).toBe(true);
  });
});

describe('npm run db:seed', () => {
  // the test database's settings come from .env.test, and env can replace them
  async function runSeed(env = {}) {
    const child = fork('db/seed.js', { env: { ...env, DB_NAME: 'serveease_test' }, silent: true, execArgv: ['--env-file=.env.test'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { output += text; });
    const [code] = await once(child, 'close');
    return { code, output: output.trim() };
  }

  it('adds the demo data once', async () => {
    expect(await runSeed()).toEqual({ code: 0, output: `Added the demo user ${DEMO_USER.email}, with addresses and bookings.` });
    const before = await readEverything();
    expect(before.bookings).toHaveLength(3);
    expect(await runSeed()).toEqual({ code: 0, output: `Nothing was changed. ${DEMO_USER.email} already exists.` });
    expect(await readEverything()).toEqual(before);
  });

  it.each(['db.example.com', '192.168.1.5', 'localhost.example.com'])('refuses to run when DB_HOST is %s', async (DB_HOST) => {
    const started = Date.now();
    expect(await runSeed({ DB_HOST })).toEqual({
      code: 1, output: 'Demo data is only for this computer, so DB_HOST must be localhost, 127.0.0.1 or ::1.',
    });
    expect(Date.now() - started).toBeLessThan(5000); // it doesn't try to connect
    expect(isEmpty(await readEverything())).toBe(true);
  });

  it('shows only the error code when MySQL refuses', async () => {
    expect(await runSeed({ DB_PASSWORD: 'secret-value' })).toEqual({ code: 1, output: 'Adding demo data failed: ER_ACCESS_DENIED_ERROR' });
  });
});
