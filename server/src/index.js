import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createPool } from './db.js';

function stopWithError(message) {
  console.error(message);
  process.exit(1);
}

function loadConfig() {
  try {
    return readConfig(process.env);
  } catch (err) {
    return stopWithError(err.message);
  }
}

const config = loadConfig();
const pool = createPool(config.database);

try {
  await pool.query('SELECT 1');
} catch (err) {
  // MySQL's own message names the user and host, so show only the code
  stopWithError(`Could not connect to the database: ${err.code}`);
}

const server = createApp({ ...config, pool }).listen(config.port, (err) => {
  if (err) stopWithError(`Could not start the server: ${err.code}`);
  console.log(`Server running on port ${config.port}`);
});

// Finish the requests in progress, then stop. Any still open after 10 seconds are cut off.
function shutDown() {
  server.close(() => pool.end());
  setTimeout(() => server.closeAllConnections(), 10_000).unref();
}

process.once('SIGINT', shutDown);
process.once('SIGTERM', shutDown);
