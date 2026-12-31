import { openTestDatabase, recreateTables } from './database.js';

// Runs once before all tests. If the safety check fails, no test runs.
export default async function setup() {
  const pool = await openTestDatabase();
  try {
    await recreateTables(pool);
  } finally {
    await pool.end();
  }
}
