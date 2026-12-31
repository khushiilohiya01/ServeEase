import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createToken } from '../src/tokens.js';
import { useTestDatabase } from './database.js';

const SECRET = 'only-used-by-these-tests-0123456789';
const HOME = {
  label: 'Home', line1: 'Flat 402, Green Glen Layout', line2: 'Bellandur', city: 'Bengaluru',
  state: 'Karnataka', postal_code: '560103', country: 'India',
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

const add = (user, changes) => send(user, 'post', '/addresses', { ...HOME, ...changes });
const addId = async (user, changes) => (await add(user, changes)).body.data.id;
const patch = (user, id, body) => send(user, 'patch', `/addresses/${id}`, body);
const remove = (user, id) => send(user, 'delete', `/addresses/${id}`);
const list = async (user) => (await send(user, 'get', '/addresses')).body.data;
const defaults = async (user) => (await list(user)).filter((a) => a.is_default).map((a) => a.label);
const labels = async (user) => (await list(user)).map((a) => a.label);

function expectNotFound(res) {
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ message: 'Address not found', errors: null });
}

describe('adding an address', () => {
  it('returns it in the shape the website uses', async () => {
    const res = await add(rahul);
    expect(res.status).toBe(201);
    // toEqual, so user_id or default_for_user would fail it, and so would is_default: 1
    expect(res.body).toEqual({
      data: { id: expect.any(Number), ...HOME, is_default: true, created_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) },
    });
    await add(rahul, { label: 'Office' });
    expect(await list(rahul)).toEqual([res.body.data, { ...res.body.data, id: expect.any(Number), label: 'Office', is_default: false, created_at: expect.any(String) }]);
  });

  it('lists the oldest first, even when a newer one is the default', async () => {
    for (const label of ['A', 'B', 'C']) await add(rahul, { label, is_default: label === 'B' });
    expect(await labels(rahul)).toEqual(['A', 'B', 'C']);
  });

  it('makes the first one the default, and a later one only if asked', async () => {
    await add(rahul, { label: 'A', is_default: false });
    expect(await defaults(rahul)).toEqual(['A']);
    await add(rahul, { label: 'B' });
    expect(await defaults(rahul)).toEqual(['A']);
    await add(rahul, { label: 'C', is_default: true });
    expect(await defaults(rahul)).toEqual(['C']);
  });

  it("leaves another user's default alone", async () => {
    await add(priya, { label: 'Priya' });
    await add(rahul, { label: 'A' });
    await add(rahul, { label: 'B', is_default: true });
    expect(await defaults(priya)).toEqual(['Priya']);
  });
});

describe('what the forms send', () => {
  it.each([
    ['profile', { ...HOME, is_default: false }],
    ['booking', HOME],
    ['cart', { label: 'Home', line1: HOME.line1, city: HOME.city, state: HOME.state, postal_code: HOME.postal_code }],
  ])('%s form is accepted', async (_name, body) => {
    const res = await send(rahul, 'post', '/addresses', body);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ line2: body.line2 ?? '', country: 'India' });
  });

  it('spaces around a value are removed, and a one-letter street is fine', async () => {
    const res = await add(rahul, { line1: ' 7 ', postal_code: ' 560103 ' });
    expect(res.body.data).toMatchObject({ line1: '7', postal_code: '560103' });
  });

  it('a blank label gets a clear message', async () => {
    expect((await add(rahul, { label: ' ' })).body.message).toBe('Please enter the address label');
  });
});

describe('checks', () => {
  const SIZES = { label: 50, line1: 255, line2: 255, city: 100, state: 100, country: 50 };

  it('accepts values as long as each column', async () => {
    const longest = Object.fromEntries(Object.entries(SIZES).map(([field, size]) => [field, 'अ'.repeat(size)]));
    const res = await add(rahul, longest);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject(longest);
  });

  it.each([
    ...Object.entries(SIZES).map(([field, size]) => [field, 'x'.repeat(size + 1)]),
    ...['label', 'line1', 'city', 'state', 'country'].map((field) => [field, '  ']),
    ['line1', 5],
    ['postal_code', '56010'], ['postal_code', '5601034'], ['postal_code', '56010a'], ['postal_code', 560103], ['postal_code', ''],
    ['id', 1], ['user_id', 1], ['created_at', '2026-01-01'], ['default_for_user', 1],
  ])('POST and PATCH refuse %s = %s', async (field, value) => {
    const id = await addId(rahul);
    const before = await list(rahul);
    for (const res of [await add(rahul, { [field]: value }), await patch(rahul, id, { [field]: value })]) {
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ message: expect.any(String), errors: { [field]: res.body.message } });
    }
    expect(await list(rahul)).toEqual(before);
  });

  it.each(['label', 'line1', 'city', 'state', 'postal_code'])('POST needs %s', async (field) => {
    const res = await add(rahul, { [field]: undefined });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.errors)).toEqual([field]);
  });

  it.each([['is_default', { is_default: false }], ['is_default', { is_default: 1 }], ['request', {}]])(
    'PATCH refuses %s in %j', async (field, body) => {
      const id = await addId(rahul);
      const res = await patch(rahul, id, body);
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.errors)).toEqual([field]);
      expect(await defaults(rahul)).toEqual(['Home']);
    }
  );
});

describe('changing an address', () => {
  it('changes only what was sent', async () => {
    const id = await addId(rahul, { country: 'Nepal' });
    const [before] = await list(rahul);
    const res = await patch(rahul, id, { label: 'Office' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { ...before, label: 'Office' } });
    expect((await patch(rahul, id, { line2: '' })).body.data).toEqual({ ...before, label: 'Office', line2: '' });
  });

  it('moves the default, and choosing the same one again is fine', async () => {
    await add(rahul, { label: 'A' });
    const id = await addId(rahul, { label: 'B' });
    for (let i = 0; i < 2; i += 1) {
      const res = await patch(rahul, id, { is_default: true });
      expect(res.body.data).toMatchObject({ id, is_default: true });
      expect(await defaults(rahul)).toEqual(['B']);
    }
  });
});

describe('deleting an address', () => {
  it('makes the oldest one left the default, if the default was deleted', async () => {
    for (const label of ['A', 'B']) await add(rahul, { label });
    const id = await addId(rahul, { label: 'C', is_default: true });
    const res = await remove(rahul, id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: null });
    expect(await labels(rahul)).toEqual(['A', 'B']);
    expect(await defaults(rahul)).toEqual(['A']);
  });

  it('keeps the default when another one is deleted', async () => {
    const id = await addId(rahul, { label: 'A' });
    await add(rahul, { label: 'B', is_default: true });
    await remove(rahul, id);
    expect(await defaults(rahul)).toEqual(['B']);
  });

  it('can delete the last one, and the next one added is the default', async () => {
    await remove(rahul, await addId(rahul));
    expect(await list(rahul)).toEqual([]);
    await add(rahul, { label: 'New' });
    expect(await defaults(rahul)).toEqual(['New']);
  });
});

describe('who can use an address', () => {
  it("one user can't read, change or delete another's", async () => {
    const id = await addId(priya, { label: 'Priya' });
    const before = await list(priya);
    expect(await list(rahul)).toEqual([]);
    await add(rahul, { label: 'Rahul' });
    expectNotFound(await patch(rahul, id, { label: 'Changed' }));
    expectNotFound(await patch(rahul, id, { is_default: true }));
    expectNotFound(await remove(rahul, id));
    expect(await list(priya)).toEqual(before);
    expect(await defaults(rahul)).toEqual(['Rahul']); // the failed change didn't clear it
  });

  it('a missing address, or an id that is not a number, gets 404', async () => {
    const id = await addId(rahul);
    // MySQL would read '5abc' as 5, so these must be refused before the query
    for (const bad of [id + 1000, `${id}abc`, `${id}.0`, `0${id}`, '0', '-1', 'abc', '9'.repeat(30), `${id}%20`]) {
      expectNotFound(await patch(rahul, bad, { label: 'Changed' }));
      expectNotFound(await remove(rahul, bad));
    }
    expect(await labels(rahul)).toEqual(['Home']);
  });

  it('every request needs a login', async () => {
    const id = await addId(rahul);
    const askAll = (user) => Promise.all([
      send(user, 'get', '/addresses'), add(user), patch(user, id, { label: 'X' }), remove(user, id),
    ]);
    expect((await askAll(null)).map((res) => res.status)).toEqual([401, 401, 401, 401]);

    await db.pool.query('DELETE FROM addresses');
    await db.pool.query('DELETE FROM users WHERE id = ?', [rahul.id]); // the token still works, but the user is gone
    expect((await askAll(rahul)).map((res) => res.status)).toEqual([401, 401, 401, 401]);
  });
});

describe('requests at the same moment', () => {
  const statuses = async (requests) => (await Promise.all(requests)).map((res) => res.status);

  // several rounds, as a race doesn't show every time
  it.each([1, 2, 3])('two first addresses leave one default (round %i)', async () => {
    expect(await statuses([add(rahul, { label: 'A' }), add(rahul, { label: 'B' })])).toEqual([201, 201]);
    expect(await list(rahul)).toHaveLength(2);
    expect(await defaults(rahul)).toHaveLength(1);
  });

  it.each([1, 2, 3])('two default changes leave one default (round %i)', async () => {
    await add(rahul, { label: 'A' });
    const ids = [await addId(rahul, { label: 'B' }), await addId(rahul, { label: 'C' })];
    expect(await statuses(ids.map((id) => patch(rahul, id, { is_default: true })))).toEqual([200, 200]);
    expect(await defaults(rahul)).toHaveLength(1);
  });

  it.each([[1, false], [2, false], [3, true], [4, true]])(
    'deleting the default while adding one leaves one default (round %i, new default: %s)', async (_round, isDefault) => {
      const id = await addId(rahul, { label: 'A' });
      expect(await statuses([remove(rahul, id), add(rahul, { label: 'B', is_default: isDefault })])).toEqual([200, 201]);
      expect(await labels(rahul)).toEqual(['B']);
      expect(await defaults(rahul)).toEqual(['B']);
    }
  );
});

describe('when a step fails halfway', () => {
  // the nth statement that changes an address fails, after the ones before it have run
  function failOnChange(nth) {
    const getConnection = db.pool.getConnection.bind(db.pool);
    let changes = 0;
    vi.spyOn(db.pool, 'getConnection').mockImplementationOnce(async () => {
      const connection = await getConnection();
      const execute = connection.execute.bind(connection);
      connection.execute = (sql, values) => {
        if (/^(INSERT|UPDATE|DELETE)/.test(sql) && (changes += 1) === nth) throw new Error('Connection lost');
        return execute(sql, values);
      };
      return connection;
    });
    return () => changes;
  }

  it.each([
    ['adding a new default', () => add(rahul, { label: 'C', is_default: true })],
    ['changing the default', (ids) => patch(rahul, ids.B, { is_default: true, label: 'Changed' })],
    ['deleting the default', (ids) => remove(rahul, ids.A)],
  ])('%s saves nothing', async (_name, act) => {
    const ids = { A: await addId(rahul, { label: 'A' }), B: await addId(rahul, { label: 'B' }) };
    const before = await list(rahul);
    const countChanges = failOnChange(2);
    expect((await act(ids)).status).toBe(500);
    expect(countChanges()).toBe(2); // so the first change did run
    expect(await list(rahul)).toEqual(before);
  });
});
