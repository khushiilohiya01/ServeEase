import { afterAll, beforeAll, beforeEach } from 'vitest';
import { TABLES, createTables } from '../db/tables.js';
import { readDatabaseConfig } from '../src/config.js';
import { createPool } from '../src/db.js';

// Tests drop and empty tables, so they must never run on any other database
const TEST_DATABASE = 'serveease_test';

function refuseUnlessTestDatabase(name) {
  if (name !== TEST_DATABASE) throw new Error(`Tests only run on the database ${TEST_DATABASE}`);
}

export async function checkTestDatabase(pool) {
  const [[row]] = await pool.query('SELECT DATABASE() AS name');
  refuseUnlessTestDatabase(row.name);
}

// The only way tests get a connection. Checks the configured name before
// connecting, then asks MySQL which database it is really using.
export async function openTestDatabase(env = process.env, options = {}) {
  const config = readDatabaseConfig(env);
  refuseUnlessTestDatabase(config.database);

  const pool = createPool({ ...config, ...options });
  try {
    await checkTestDatabase(pool);
    return pool;
  } catch (err) {
    await pool.end();
    throw err;
  }
}

// later tables point at earlier ones, so they go first
const LAST_TO_FIRST = [...TABLES].reverse();

export async function recreateTables(pool) {
  await pool.query('DROP TABLE IF EXISTS ??', [LAST_TO_FIRST]);
  await createTables(pool);
}

// Gives a test file a connection to the test database, with every table empty before each test
export function useTestDatabase() {
  const db = {};
  beforeAll(async () => { db.pool = await openTestDatabase(); });
  beforeEach(async () => {
    for (const table of LAST_TO_FIRST) await db.pool.query('DELETE FROM ??', [table]);
  });
  afterAll(() => db.pool?.end());
  return db;
}
