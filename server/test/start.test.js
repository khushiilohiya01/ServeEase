import { fork } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { expect, it } from 'vitest';

// Windows can't send a real stop signal to another process, so this passes one on from a message
const RELAY_SIGNAL = "process.once('message', (signal) => { process.disconnect(); process.emit(signal); });";

const SITE = { CORS_ORIGIN: 'http://localhost:5173' };

// the test database's settings come from .env.test, and env can replace them
function start(env, { useEnvFile = true } = {}) {
  const child = fork('src/index.js', {
    env,
    silent: true,
    execArgv: [
      ...(useEnvFile ? ['--env-file=.env.test'] : []),
      '--import', `data:text/javascript,${encodeURIComponent(RELAY_SIGNAL)}`,
    ],
  });
  child.output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { child.output += text; });
  return child;
}

async function listenOnFreePort() {
  const server = createServer().listen(0);
  await once(server, 'listening');
  return server;
}

it('does not start without its settings, and names them only', async () => {
  const child = start({ PORT: 'secret-value' }, { useEnvFile: false });
  const [code] = await once(child, 'close');
  expect(code).toBe(1);
  expect(child.output.trim())
    .toBe('Missing or invalid settings: PORT, CORS_ORIGIN, JWT_SECRET, DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD');
});

it.each([
  ['the password is wrong', { DB_PASSWORD: 'secret-value' }, 'ER_ACCESS_DENIED_ERROR'],
  ['MySQL is not running', { DB_PORT: '1' }, 'ECONNREFUSED'],
])('does not start when %s, and shows only the error code', async (_name, setting, errorCode) => {
  const child = start({ PORT: '4999', ...SITE, ...setting });
  const [code] = await once(child, 'close');
  expect(code).toBe(1);
  expect(child.output.trim()).toBe(`Could not connect to the database: ${errorCode}`);
});

it('stops with an error when the port is taken', async () => {
  const other = await listenOnFreePort();
  const child = start({ PORT: String(other.address().port), ...SITE });
  const [code] = await once(child, 'close');
  other.close();
  expect(code).toBe(1);
  expect(child.output.trim()).toBe('Could not start the server: EADDRINUSE');
});

it.each(['SIGINT', 'SIGTERM'])('answers requests, then shuts down cleanly on %s', async (signal) => {
  const other = await listenOnFreePort();
  const { port } = other.address();
  await new Promise((resolve) => other.close(resolve));

  const child = start({ PORT: String(port), ...SITE });
  await once(child.stdout, 'data');
  const res = await fetch(`http://localhost:${port}/health`);
  expect(await res.json()).toEqual({ data: { status: 'ok' } });

  child.send(signal);
  const [code] = await once(child, 'close');
  expect(code).toBe(0);
});
