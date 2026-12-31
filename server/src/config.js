// Each setting turns its text into a value, or into null if it isn't usable
const APP_SETTINGS = {
  PORT: parsePort,
  // one or more website addresses, separated by commas
  CORS_ORIGIN: (text) => {
    const origins = text.split(',').map((origin) => origin.trim());
    return origins.every(isOrigin) ? origins : null;
  },
  // signs the login tokens, so it must be too long to guess
  JWT_SECRET: (text) => (text.length >= 32 ? text : null),
  // optional: how many proxies the host puts in front of the server
  TRUST_PROXY: (text) => (/^\d?$/.test(text) ? Number(text) : null),
};

const DATABASE_SETTINGS = {
  DB_HOST: (text) => text || null,
  DB_PORT: parsePort,
  DB_NAME: (text) => text || null,
  DB_USER: (text) => text || null,
  DB_PASSWORD: (text) => text || null,
};

function parsePort(text) {
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 65535 ? Number(text) : null;
}

// 'https://example.com' is an origin, but '*' and 'https://example.com/path' are not
function isOrigin(text) {
  return /^https?:\/\//.test(text) && URL.canParse(text) && new URL(text).origin === text;
}

// Throws an error that names the bad settings but never shows their values
function readSettings(settings, env) {
  const values = {};
  for (const [name, parse] of Object.entries(settings)) values[name] = parse(env[name] ?? '');

  const bad = Object.keys(values).filter((name) => values[name] === null);
  if (bad.length) throw new Error(`Missing or invalid settings: ${bad.join(', ')}`);
  return values;
}

const toDatabaseConfig = (values) => ({
  host: values.DB_HOST,
  port: values.DB_PORT,
  database: values.DB_NAME,
  user: values.DB_USER,
  password: values.DB_PASSWORD,
});

// Everything the server needs
export function readConfig(env) {
  const values = readSettings({ ...APP_SETTINGS, ...DATABASE_SETTINGS }, env);
  return {
    port: values.PORT,
    corsOrigins: values.CORS_ORIGIN,
    jwtSecret: values.JWT_SECRET,
    trustProxy: values.TRUST_PROXY,
    database: toDatabaseConfig(values),
  };
}

// Only the database part, for scripts and tests that don't start the server
export function readDatabaseConfig(env) {
  return toDatabaseConfig(readSettings(DATABASE_SETTINGS, env));
}
