// Adds a demo user with addresses and bookings to the database named in .env.
// It never changes or deletes anything that is already there.
import { readDatabaseConfig } from '../src/config.js';
import { THIS_COMPUTER, createPool } from '../src/db.js';
import { DEMO_USER, addDemoData } from './demoData.js';

let pool;
try {
  const config = readDatabaseConfig(process.env);
  // anyone could log in, as the demo password is public
  if (!THIS_COMPUTER.includes(config.host)) {
    throw new Error('Demo data is only for this computer, so DB_HOST must be localhost, 127.0.0.1 or ::1.');
  }
  pool = createPool(config);
  console.log(await addDemoData(pool)
    ? `Added the demo user ${DEMO_USER.email}, with addresses and bookings.`
    : `Nothing was changed. ${DEMO_USER.email} already exists.`);
} catch (err) {
  // MySQL's own message names the user and host, so show only the code
  console.error(err.code ? `Adding demo data failed: ${err.code}` : err.message);
  process.exitCode = 1;
} finally {
  await pool?.end();
}
