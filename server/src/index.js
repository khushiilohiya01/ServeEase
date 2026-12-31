import { createApp } from './app.js';
import { readConfig } from './config.js';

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
const server = createApp(config).listen(config.port, (err) => {
  if (err) stopWithError(`Could not start the server: ${err.code}`);
  console.log(`Server running on port ${config.port}`);
});

// Finish the requests in progress, then stop. Any still open after 10 seconds are cut off.
function shutDown() {
  server.close();
  setTimeout(() => server.closeAllConnections(), 10_000).unref();
}

process.once('SIGINT', shutDown);
process.once('SIGTERM', shutDown);
