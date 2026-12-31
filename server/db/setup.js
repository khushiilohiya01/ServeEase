// Creates the tables in the database named in .env. It never drops or empties anything.
import { readDatabaseConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { TABLES, createTables } from './tables.js';

let pool;
try {
  pool = createPool(readDatabaseConfig(process.env));
  const existing = await createTables(pool);
  console.log(existing.length
    ? `Nothing was changed. These tables already exist: ${existing.join(', ')}`
    : `Created the tables: ${TABLES.join(', ')}`);
} catch (err) {
  // MySQL's own message names the user and host, so show only the code
  console.error(err.code ? `Setup failed: ${err.code}` : err.message);
  process.exitCode = 1;
} finally {
  await pool?.end();
}
