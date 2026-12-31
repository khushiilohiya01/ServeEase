import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

const SITE = 'http://localhost:5173';
const app = createApp({ corsOrigins: [SITE, 'https://shop.example'] });

let log;
let logError;

beforeEach(() => {
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  logError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

const postJson = (body) => request(app).post('/health').set('Content-Type', 'application/json').send(body);

it('says it is healthy', async () => {
  const res = await request(app).get('/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ data: { status: 'ok' } });
});

it('sends security headers and does not name Express', async () => {
  const { headers } = await request(app).get('/health');
  expect(headers).toMatchObject({ 'x-content-type-options': 'nosniff', 'content-security-policy': expect.any(String) });
  expect(headers).not.toHaveProperty('x-powered-by');
});

describe('CORS', () => {
  it.each([SITE, 'https://shop.example'])('allows %s, without credentials', async (origin) => {
    const { headers } = await request(app).get('/health').set('Origin', origin);
    expect(headers['access-control-allow-origin']).toBe(origin);
    expect(headers).not.toHaveProperty('access-control-allow-credentials');
  });

  it.each([
    'https://evil.example', 'http://localhost:5174', 'https://localhost:5173', 'http://localhost:5173.evil.example', 'null',
  ])('does not allow %s', async (origin) => {
    const { headers } = await request(app).get('/health').set('Origin', origin);
    expect(headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('lets the site send JSON and a login token', async () => {
    const res = await request(app).options('/health').set('Origin', SITE).set('Access-Control-Request-Method', 'PATCH');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-methods']).toBe('GET,POST,PATCH,DELETE');
    expect(res.headers['access-control-allow-headers']).toBe('Content-Type,Authorization');
  });
});

describe('errors', () => {
  it('answers an unknown path with a JSON 404', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: 'Not found', errors: null });
  });

  it('answers invalid JSON with 400', async () => {
    const res = await postJson('{"password": "hunter2"');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: 'The request body is not valid JSON.', errors: null });
  });

  it('accepts a body of 20 KB and answers a larger one with 413', async () => {
    const jsonOfSize = (bytes) => JSON.stringify('x'.repeat(bytes - 4)).replace(/^(.*)$/, '[$1]');
    expect(jsonOfSize(20 * 1024)).toHaveLength(20 * 1024);
    expect((await postJson(jsonOfSize(20 * 1024))).status).toBe(404); // read, but nothing to post to

    const res = await postJson(jsonOfSize(20 * 1024 + 1));
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ message: 'The request body is too large.', errors: null });
  });

  it('answers a badly encoded address with 400', async () => {
    const broken = express().get('/items/:id', (req, res) => res.json({})).use(errorHandler);
    const res = await request(broken).get('/items/%E0%A4%A');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: 'The request could not be read.', errors: null });
  });

  it.each([
    ['thrown', () => { throw Object.assign(new Error('Duplicate rahul@example.com'), { code: 'ER_DUP_ENTRY' }); }],
    ['from async code', async () => { throw Object.assign(new Error('Duplicate rahul@example.com'), { code: 'ER_DUP_ENTRY' }); }],
  ])('hides the details of an unexpected error %s', async (_name, handler) => {
    const broken = express().get('/', handler).use(errorHandler);
    const res = await request(broken).get('/');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: 'Something went wrong. Please try again.', errors: null });

    // the log says where it failed, but leaves out the message
    const logged = logError.mock.calls.flat().join('\n');
    expect(logged).toContain('ER_DUP_ENTRY');
    expect(logged).toContain('app.test.js');
    expect(logged).not.toContain('rahul@example.com');
  });

  it('cuts off an answer that fails half way, without logging the details', async () => {
    const broken = express().get('/', (req, res) => {
      res.write('half');
      throw new Error('Duplicate rahul@example.com');
    }).use(errorHandler);
    broken.set('env', 'development'); // Express logs nothing itself in the test environment
    await expect(request(broken).get('/')).rejects.toThrow('aborted');
    expect(logError.mock.calls.flat().join('\n')).not.toContain('rahul@example.com');
  });
});

it('logs each request without its query, headers or body', async () => {
  await request(app).post('/health?email=rahul@example.com').set('Authorization', 'Bearer abc.def').send({ password: 'hunter2' });
  expect(log.mock.calls).toEqual([[expect.stringMatching(/^POST \/health 404 \d+ms$/)]]);
});
