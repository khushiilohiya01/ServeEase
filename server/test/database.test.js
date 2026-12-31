import { describe, expect, it, vi } from 'vitest';
import { TABLES, createTables } from '../db/tables.js';
import { createPool, withTransaction } from '../src/db.js';
import { checkTestDatabase, openTestDatabase, useTestDatabase } from './database.js';

const NOW = new Date('2026-12-31T20:15:30Z');
const db = useTestDatabase();

async function insert(table, row) {
  const [result] = await db.pool.query('INSERT INTO ?? SET ?', [table, row]);
  return result.insertId;
}

const addUser = (email = 'rahul@example.com') =>
  insert('users', { full_name: 'Rahul', email, password_hash: 'x'.repeat(60), created_at: NOW });

const addAddress = (userId, isDefault) => insert('addresses', {
  user_id: userId, label: 'Home', line1: '1 Main Road', city: 'Bengaluru', state: 'Karnataka',
  postal_code: '560034', is_default: isDefault, created_at: NOW,
});

const addBooking = (userId, changes) => insert('bookings', {
  user_id: userId, request_id: 'request-1', request_hash: 'x'.repeat(64), status: 'pending', scheduled_at: NOW,
  address_snapshot: '{}', subtotal: 500, tax_amount: 90, platform_fee: 49, total_amount: 639, created_at: NOW, ...changes,
});

const addItem = (bookingId, changes) => insert('booking_items', {
  booking_id: bookingId, line_no: 1, service_id: 'tap-leaking', quantity: 1, price: 500, service_snapshot: '{}', ...changes,
});

const addPayment = (bookingId, changes) =>
  insert('payments', { booking_id: bookingId, amount: 639, status: 'pending', created_at: NOW, ...changes });

const breaks = (code, rule) => expect.objectContaining({ code, message: expect.stringContaining(rule) });
const count = async (table) => (await db.pool.query('SELECT COUNT(*) AS total FROM ??', [table]))[0][0].total;

describe('the safety check', () => {
  it.each(['serveease', 'SERVEEASE_TEST', 'serveease_test2', 'serveease_test ', 'mysql'])(
    'refuses the configured name "%s" without connecting', async (name) => {
      // nothing listens on port 1, so trying to connect would give another error
      const env = { DB_HOST: 'localhost', DB_PORT: '1', DB_NAME: name, DB_USER: 'nobody', DB_PASSWORD: 'none' };
      await expect(openTestDatabase(env)).rejects.toThrow('Tests only run on the database serveease_test');
    }
  );

  it.each(['serveease', 'SERVEEASE_TEST', null])('refuses when MySQL says the database is %s', async (name) => {
    const pool = { query: vi.fn(async () => [[{ name }]]) };
    await expect(checkTestDatabase(pool)).rejects.toThrow('Tests only run on the database serveease_test');
    expect(pool.query.mock.calls).toEqual([['SELECT DATABASE() AS name']]);
  });
});

describe('each test starts empty', () => {
  it.each(['first', 'second'])('%s', async () => {
    expect(await Promise.all(TABLES.map(count))).toEqual([0, 0, 0, 0, 0]);
    const bookingId = await addBooking(await addUser());
    await addItem(bookingId);
    await addPayment(bookingId);
  });
});

it('changes nothing when the tables already exist', async () => {
  await addUser();
  expect((await createTables(db.pool)).sort()).toEqual([...TABLES].sort());
  expect(await count('users')).toBe(1);
});

describe('rules', () => {
  it('allows one account per email, whatever its capitals', async () => {
    await addUser('rahul@example.com');
    await addUser('priya@example.com');
    await expect(addUser('Rahul@Example.com')).rejects.toEqual(breaks('ER_DUP_ENTRY', 'uq_users_email'));
  });

  it('allows one default address per user, and any number of others', async () => {
    const [rahul, priya] = [await addUser('rahul@example.com'), await addUser('priya@example.com')];
    for (const isDefault of [false, false, true, false]) await addAddress(rahul, isDefault);
    await addAddress(priya, true);
    await expect(addAddress(rahul, true)).rejects.toEqual(breaks('ER_DUP_ENTRY', 'uq_addresses_one_default'));

    // another address can't be made the default either, until the first one stops being it
    const makeDefault = () => db.pool.query('UPDATE addresses SET is_default = TRUE WHERE user_id = ? ORDER BY id LIMIT 1', [rahul]);
    await expect(makeDefault()).rejects.toEqual(breaks('ER_DUP_ENTRY', 'uq_addresses_one_default'));
    await db.pool.query('UPDATE addresses SET is_default = FALSE WHERE user_id = ?', [rahul]);
    await makeDefault();
  });

  it('allows a request_id once per user, but lets another user have the same one', async () => {
    const [rahul, priya] = [await addUser('rahul@example.com'), await addUser('priya@example.com')];
    await addBooking(rahul);
    await addBooking(priya);
    await addBooking(rahul, { request_id: 'request-2' });
    await expect(addBooking(rahul)).rejects.toEqual(breaks('ER_DUP_ENTRY', 'uq_bookings_request'));
  });

  it('refuses a total that does not add up', async () => {
    const userId = await addUser();
    await addBooking(userId, { total_amount: 639 });
    for (const total of [638, 640]) {
      await expect(addBooking(userId, { request_id: 'request-2', total_amount: total }))
        .rejects.toEqual(breaks('ER_CHECK_CONSTRAINT_VIOLATED', 'ck_bookings_total'));
    }
  });

  it('refuses a status the app does not use', async () => {
    await expect(addBooking(await addUser(), { status: 'in_progress' })).rejects.toEqual(breaks('WARN_DATA_TRUNCATED', 'status'));
  });

  it('needs a quantity of at least 1', async () => {
    const bookingId = await addBooking(await addUser());
    await addItem(bookingId, { quantity: 1 });
    await expect(addItem(bookingId, { line_no: 2, quantity: 0 }))
      .rejects.toEqual(breaks('ER_CHECK_CONSTRAINT_VIOLATED', 'ck_items_quantity'));
  });

  it('allows one payment per booking', async () => {
    const bookingId = await addBooking(await addUser());
    await addPayment(bookingId);
    await expect(addPayment(bookingId)).rejects.toEqual(breaks('ER_DUP_ENTRY', 'uq_payments_booking'));
  });

  it.each([
    ['pending', false], ['cancelled', false], ['succeeded', true], ['refunded', true],
  ])('a %s payment has a paid_at date: %s', async (status, isPaid) => {
    const bookingId = await addBooking(await addUser());
    await expect(addPayment(bookingId, { status, paid_at: isPaid ? null : NOW }))
      .rejects.toEqual(breaks('ER_CHECK_CONSTRAINT_VIOLATED', 'ck_payments_paid'));
    await addPayment(bookingId, { status, paid_at: isPaid ? NOW : null });
  });

  it('refuses rows that point at nothing', async () => {
    const missing = (rule) => breaks('ER_NO_REFERENCED_ROW_2', rule);
    await expect(addAddress(999, false)).rejects.toEqual(missing('fk_addresses_user'));
    await expect(addBooking(999)).rejects.toEqual(missing('fk_bookings_user'));
    await expect(addItem(999)).rejects.toEqual(missing('fk_items_booking'));
    await expect(addPayment(999)).rejects.toEqual(missing('fk_payments_booking'));
  });

  it('refuses to delete a user who still has a booking', async () => {
    const userId = await addUser();
    await addBooking(userId);
    await expect(db.pool.query('DELETE FROM users WHERE id = ?', [userId]))
      .rejects.toEqual(breaks('ER_ROW_IS_REFERENCED_2', 'fk_bookings_user'));
  });
});

describe('values', () => {
  it('saves a date in UTC and reads the same one back', async () => {
    await addBooking(await addUser(), { scheduled_at: NOW });
    const [[row]] = await db.pool.query('SELECT scheduled_at, CAST(scheduled_at AS CHAR) AS saved FROM bookings');
    expect(row).toEqual({ scheduled_at: NOW, saved: '2026-12-31 20:15:30' });
  });

  it('reads the same JSON back', async () => {
    const address = { label: 'घर', line1: "12 \"B\" O'Brien Road \\ 2", floor: 3, lift: true, notes: null, tags: ['a', { b: 1.5 }] };
    await addBooking(await addUser(), { address_snapshot: JSON.stringify(address) });
    const [[row]] = await db.pool.query('SELECT address_snapshot FROM bookings');
    expect(row.address_snapshot).toEqual(address);
  });
});

describe('the connection pool', () => {
  it('refuses a second statement in one query', async () => {
    await expect(db.pool.query('SELECT 1; SELECT 2')).rejects.toMatchObject({ code: 'ER_PARSE_ERROR' });
  });

  it.each([['localhost', true], ['db.example.com', false]])('for %s, fetching the public key is allowed: %s', (host, allowed) => {
    const pool = createPool({ host, user: 'nobody' }); // connects only when first used
    expect(pool.pool.config.connectionConfig.allowPublicKeyRetrieval).toBe(allowed);
  });
});

describe('withTransaction', () => {
  const addUserWith = (connection) => connection.query('INSERT INTO users SET ?', [
    { full_name: 'Rahul', email: 'rahul@example.com', password_hash: 'x'.repeat(60), created_at: NOW },
  ]);

  // a pool of one, so a connection that isn't returned leaves nothing for the next query
  async function withPoolOfOne(test) {
    const pool = await openTestDatabase(process.env, { connectionLimit: 1, waitForConnections: false });
    try {
      await test(pool);
    } finally {
      await pool.end();
    }
  }

  it('saves the changes, passes on the result and returns the connection', () => withPoolOfOne(async (pool) => {
    const result = await withTransaction(pool, async (connection) => {
      await addUserWith(connection);
      expect(await count('users')).toBe(0); // others can't see it yet
      return 'done';
    });
    expect(result).toBe('done');
    expect(await count('users')).toBe(1);
    await pool.query('SELECT 1');
  }));

  it.each([
    ['our own code', () => { throw new Error('No slots left'); }, 'No slots left'],
    ['MySQL', addUserWith, 'Duplicate entry'],
  ])('saves nothing after an error from %s, and returns the connection', (_name, fail, message) => withPoolOfOne(async (pool) => {
    await expect(withTransaction(pool, async (connection) => {
      await addUserWith(connection);
      await fail(connection);
    })).rejects.toThrow(message);
    // the same connection sees nothing either, so it was rolled back and not left open
    expect((await pool.query('SELECT COUNT(*) AS total FROM users'))[0][0].total).toBe(0);
  }));

  it('passes on the error when the connection is lost, and the pool still works', () => withPoolOfOne(async (pool) => {
    await expect(withTransaction(pool, async (connection) => {
      await addUserWith(connection);
      connection.destroy();
      throw new Error('Connection lost');
    })).rejects.toThrow('Connection lost');
    await pool.query('SELECT 1');
    expect(await count('users')).toBe(0);
  }));
});
