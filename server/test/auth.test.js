import { createHmac } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { useTestDatabase } from './database.js';

const SECRET = 'only-used-by-these-tests-0123456789';
const RAHUL = { full_name: 'Rahul Sharma', email: 'rahul@example.com', password: 'demopassword', phone: '98765 00000' };

const db = useTestDatabase();
let app;
let logs;

beforeEach(() => {
  logs = [];
  for (const name of ['log', 'error']) vi.spyOn(console, name).mockImplementation((...args) => logs.push(args.join(' ')));
  app = createApp({ corsOrigins: [], jwtSecret: SECRET, pool: db.pool });
});

afterEach(() => vi.restoreAllMocks());

const register = (changes) => request(app).post('/auth/register').send({ ...RAHUL, ...changes });
const login = (changes) => request(app).post('/auth/login').send({ email: RAHUL.email, password: RAHUL.password, ...changes });
const getMe = (token) => request(app).get('/auth/me').set('Authorization', `Bearer ${token}`);
const patchMe = (token, body) => request(app).patch('/auth/me').set('Authorization', `Bearer ${token}`).send(body);
const users = async () => (await db.pool.query('SELECT * FROM users'))[0];

async function registerAndLogin() {
  await register();
  return (await login()).body.data; // { token, user }
}

describe('POST /auth/register', () => {
  it('creates the account and returns it without the password', async () => {
    const res = await register({ full_name: '  Rahul Sharma ', email: '  Rahul@Example.COM ' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      data: {
        id: expect.any(Number), full_name: 'Rahul Sharma', email: 'rahul@example.com', phone: '98765 00000',
        created_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      },
    });
    expect(Math.abs(new Date(res.body.data.created_at) - Date.now())).toBeLessThan(5000);
  });

  it('saves only a bcrypt hash of cost 12', async () => {
    await register();
    const [user] = await users();
    expect(JSON.stringify(user)).not.toContain(RAHUL.password);
    expect(bcrypt.getRounds(user.password_hash)).toBe(12);
    expect(await bcrypt.compare(RAHUL.password, user.password_hash)).toBe(true);
  });

  it('works without a phone number', async () => {
    expect((await register({ phone: undefined })).body.data.phone).toBe('');
  });

  it.each([
    ['full_name', 'A'], ['full_name', 'x'.repeat(101)], ['full_name', undefined],
    ['email', 'not-an-email'], ['email', `${'x'.repeat(250)}@example.com`], ['email', undefined],
    ['phone', '9'.repeat(21)],
    ['password', 'seven77'], ['password', 'x'.repeat(73)], ['password', undefined],
    ['password', 'अ'.repeat(25)], // 25 characters, but 75 bytes
    ['id', 7], ['status', 'admin'],
  ])('refuses %s = %s', async (field, value) => {
    const res = await register({ [field]: value });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: expect.any(String), errors: { [field]: res.body.message } });
    expect(await users()).toHaveLength(0);
  });

  it.each([['8 characters', '12345678'], ['72 bytes', 'अ'.repeat(24)]])('accepts a password of %s', async (_name, password) => {
    expect((await register({ password })).status).toBe(201);
    expect((await login({ password })).status).toBe(200);
  });

  it('answers a used email with 409, whatever its capitals', async () => {
    await register();
    const res = await register({ email: 'RAHUL@example.com' });
    const message = 'An account with this email already exists. Please sign in.';
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message, errors: { email: message } });
  });

  it('creates one account when two sign-ups arrive together', async () => {
    const answers = await Promise.all([register(), register()]);
    expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await users()).toHaveLength(1);
  });

  it('does not call any other database error a used email', async () => {
    const error = Object.assign(new Error('Duplicate rahul@example.com'), {
      code: 'ER_DUP_ENTRY', sqlMessage: "Duplicate entry '1' for key 'users.PRIMARY'",
    });
    vi.spyOn(db.pool, 'execute').mockRejectedValueOnce(error);
    expect((await register()).status).toBe(500);
  });
});

describe('POST /auth/login', () => {
  it('returns a token and the user', async () => {
    const { body: { data: user } } = await register();
    const res = await login({ email: ' RAHUL@example.com ' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { token: expect.any(String), user } });
    expect((await getMe(res.body.data.token)).body).toEqual({ data: user });
  });

  it('gives the same answer for an unknown email, and does the same work', async () => {
    await register();
    const compare = vi.spyOn(bcrypt, 'compare');
    const wrongPassword = await login({ password: 'wrong-password' });
    const unknownEmail = await login({ email: 'nobody@example.com' });

    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body).toEqual({ message: 'Incorrect email or password', errors: null });
    expect([unknownEmail.status, unknownEmail.body]).toEqual([wrongPassword.status, wrongPassword.body]);
    expect(compare.mock.calls.map(([, hash]) => bcrypt.getRounds(hash))).toEqual([12, 12]);
  });

  it('does not say which rule a password breaks', async () => {
    await register({ password: 'x'.repeat(72) });
    // bcrypt ignores everything after 72 bytes, so the long one would match without a check
    for (const password of ['123', 'x'.repeat(73)]) {
      const res = await login({ password });
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Incorrect email or password');
    }
  });

  it.each([['email', 'not-an-email'], ['email', undefined], ['password', ''], ['password', undefined], ['password', { a: 1 }]])(
    'refuses %s = %s', async (field, value) => {
      const res = await login({ [field]: value });
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.errors)).toEqual([field]);
    }
  );
});

describe('tokens', () => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const seconds = () => Math.floor(Date.now() / 1000);

  // built by hand, so these tests don't rely on the library that checks them
  function makeToken({ header, payload, secret = SECRET, hash = 'sha256' }) {
    const text = `${part({ alg: 'HS256', typ: 'JWT', ...header })}.${part(payload)}`;
    return `${text}.${createHmac(hash, secret).update(text).digest('base64url')}`;
  }

  const expectRefused = (res) => {
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: 'Please sign in to continue', errors: null });
  };

  it('hold only the user id, issue time and expiry, for 24 hours', async () => {
    const { token, user } = await registerAndLogin();
    const { header, payload } = jwt.decode(token, { complete: true });
    expect(header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(payload).toEqual({ sub: String(user.id), iat: expect.any(Number), exp: payload.iat + 24 * 60 * 60 });
    expect(Math.abs(payload.iat - seconds())).toBeLessThan(5);
  });

  it('are refused when expired, altered, or signed another way', async () => {
    const { token, user } = await registerAndLogin();
    const good = { sub: String(user.id), iat: seconds(), exp: seconds() + 60 };
    expect((await getMe(makeToken({ payload: good }))).status).toBe(200); // so the ones below fail for the right reason

    const [header, , signature] = token.split('.');
    const bad = {
      expired: makeToken({ payload: { ...good, exp: seconds() - 1 } }),
      altered: `${header}.${part({ ...good, sub: '999' })}.${signature}`,
      'wrong secret': makeToken({ payload: good, secret: 'another-secret-another-secret-123456' }),
      'none algorithm': `${part({ alg: 'none', typ: 'JWT' })}.${part(good)}.`,
      'HS512 with the right secret': makeToken({ header: { alg: 'HS512' }, payload: good, hash: 'sha512' }),
      'not a token': 'hello',
    };
    for (const [name, value] of Object.entries(bad)) {
      const res = await getMe(value);
      expect(res.status, name).toBe(401);
      expectRefused(res);
    }
  });

  it.each([[undefined], ['Bearer'], ['Basic cmFodWw6cGFzcw==']])('are needed: Authorization = %s', async (value) => {
    for (const method of ['get', 'patch']) {
      const req = request(app)[method]('/auth/me');
      if (value) req.set('Authorization', value);
      expectRefused(await req);
    }
  });

  it('are refused when the user no longer exists', async () => {
    const { token } = await registerAndLogin();
    await db.pool.query('DELETE FROM users');
    expectRefused(await getMe(token));
    expectRefused(await patchMe(token, { full_name: 'Rahul Verma' }));
  });
});

describe('PATCH /auth/me', () => {
  it('changes the name and phone of this user only', async () => {
    const { token, user } = await registerAndLogin();
    await register({ email: 'priya@example.com', full_name: 'Priya' });

    const res = await patchMe(token, { full_name: ' Rahul Verma ', phone: '' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { ...user, full_name: 'Rahul Verma', phone: '' } });
    expect((await patchMe(token, { phone: '12345' })).body.data).toMatchObject({ full_name: 'Rahul Verma', phone: '12345' });
    expect((await users()).map((row) => row.full_name)).toEqual(['Rahul Verma', 'Priya']);
  });

  it.each([
    ['id', { id: 99 }], ['email', { email: 'new@example.com' }], ['status', { status: 'admin' }],
    ['password', { password: 'changed-password' }], ['full_name', { full_name: ' ' }], ['request', {}],
  ])('refuses a change of %s', async (field, body) => {
    const { token, user } = await registerAndLogin();
    const res = await patchMe(token, field === 'full_name' || field === 'request' ? body : { full_name: 'Changed', ...body });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.errors)).toEqual([field]);
    expect((await getMe(token)).body.data).toEqual(user);
  });
});

it('POST /auth/logout works with or without a login', async () => {
  const res = await request(app).post('/auth/logout');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ data: null });
});

it('never returns or logs a password, hash or token, and logs the user id', async () => {
  const answers = [await register(), await register(), await login({ password: 'wrong-password' })];
  const { body: { data: { token, user } } } = await login();
  answers.push(await getMe(token), await patchMe(token, { phone: '1' }), await patchMe(token, { password: RAHUL.password }));
  vi.spyOn(db.pool, 'execute').mockRejectedValueOnce(Object.assign(new Error(`${RAHUL.email} ${token}`), { code: 'ER_X' }));
  answers.push(await getMe(token));
  expect(answers.at(-1).status).toBe(500);

  const [{ password_hash: hash }] = await users();
  const text = JSON.stringify([answers.map((res) => [res.body, res.headers]), logs]);
  for (const secret of [RAHUL.password, 'wrong-password', hash, token, SECRET]) expect(text).not.toContain(secret);
  expect(logs.join('\n')).not.toContain(RAHUL.email);

  const requests = logs.filter((line) => /^(GET|POST|PATCH) /.test(line)).map((line) => line.replace(/\d+ms/, 'ms'));
  expect(requests).toEqual([
    'POST /auth/register 201 ms', 'POST /auth/register 409 ms', 'POST /auth/login 401 ms', 'POST /auth/login 200 ms',
    `GET /auth/me 200 ms user ${user.id}`, `PATCH /auth/me 200 ms user ${user.id}`,
    `PATCH /auth/me 400 ms user ${user.id}`, `GET /auth/me 500 ms user ${user.id}`,
  ]);
});
