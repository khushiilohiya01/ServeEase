import bcrypt from 'bcrypt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { useTestDatabase } from './database.js';

const RIGHT = 'demopassword';
const TOO_MANY = { message: 'Too many attempts. Please try again later.', errors: null };

const db = useTestDatabase();
let app;

const newApp = (settings) => createApp({ corsOrigins: [], jwtSecret: 'x'.repeat(32), pool: db.pool, ...settings });

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // real bcrypt is tested in auth.test.js, and would make these tests slow
  vi.spyOn(bcrypt, 'hash').mockImplementation(async () => 'x'.repeat(60));
  vi.spyOn(bcrypt, 'compare').mockImplementation(async (password) => password === RIGHT);
  app = newApp();
  await register('rahul@example.com', newApp());
});

afterEach(() => vi.restoreAllMocks());

const post = (path, body, { to = app, forwardedFor } = {}) => {
  const req = request(to).post(path);
  if (forwardedFor) req.set('X-Forwarded-For', forwardedFor);
  return req.send(body);
};
const login = (password, options) => post('/auth/login', { email: 'rahul@example.com', password }, options);
const register = (email, to) => post('/auth/register', { full_name: 'Rahul', email, password: RIGHT }, { to });

async function statuses(count, send) {
  const list = [];
  for (let i = 0; i < count; i += 1) list.push((await send(i)).status);
  return list;
}

const times = (count, status) => Array(count).fill(status);

function expectTooMany(res, seconds) {
  expect(res.status).toBe(429);
  expect(res.body).toEqual(TOO_MANY);
  const wait = Number(res.headers['retry-after']);
  expect(wait).toBeGreaterThan(seconds - 30);
  expect(wait).toBeLessThanOrEqual(seconds);
}

describe('logins', () => {
  it('stop after 10 failures, for 15 minutes, even with the right password', async () => {
    expect(await statuses(10, () => login('wrong'))).toEqual(times(10, 401));
    expectTooMany(await login('wrong'), 15 * 60);
    expectTooMany(await login(RIGHT), 15 * 60);
  });

  it('that succeed do not count', async () => {
    expect(await statuses(12, () => login(RIGHT))).toEqual(times(12, 200));
    expect(await statuses(10, () => login('wrong'))).toEqual(times(10, 401));
  });

  it('with invalid input do not count', async () => {
    expect(await statuses(12, () => login(''))).toEqual(times(12, 400));
    expect((await login('wrong')).status).toBe(401);
  });

  it('that fail because the server is broken do not count', async () => {
    vi.spyOn(db.pool, 'execute').mockRejectedValue(new Error('Database is down'));
    expect(await statuses(12, () => login(RIGHT))).toEqual(times(12, 500));
  });

  it('sent all at once are limited too', async () => {
    const answers = await Promise.all(times(15, 'wrong').map((password) => login(password)));
    expect(answers.filter((res) => res.status === 401)).toHaveLength(10);
  });
});

describe('sign-ups', () => {
  it('stop after 5, for an hour, without blocking logins', async () => {
    expect(await statuses(5, (i) => register(`user${i}@example.com`))).toEqual(times(5, 201));
    expectTooMany(await register('user6@example.com'), 60 * 60);
    expect((await login(RIGHT)).status).toBe(200);
  });

  it('with a used email count, but invalid input does not', async () => {
    expect(await statuses(6, () => register('not-an-email'))).toEqual(times(6, 400));
    expect(await statuses(6, () => register('rahul@example.com'))).toEqual([...times(5, 409), 429]);
  });
});

it('counts separately for each app', async () => {
  await statuses(11, () => login('wrong'));
  expect((await login('wrong')).status).toBe(429);
  expect((await login('wrong', { to: newApp() })).status).toBe(401);
});

describe('X-Forwarded-For', () => {
  it('is ignored when no proxy is trusted, so a fake one does not help', async () => {
    const seen = await statuses(11, (i) => login('wrong', { forwardedFor: `203.0.113.${i}` }));
    expect(seen).toEqual([...times(10, 401), 429]);
  });

  it('is read behind one trusted proxy, using only the address that proxy added', async () => {
    const to = newApp({ trustProxy: 1 });
    const seen = await statuses(11, (i) => login('wrong', { to, forwardedFor: `203.0.113.${i}, 198.51.100.1` }));
    expect(seen).toEqual([...times(10, 401), 429]);
    expect((await login('wrong', { to, forwardedFor: '198.51.100.2' })).status).toBe(401);
  });
});
