// Each setting turns its text into a value, or into null if it isn't usable
const SETTINGS = {
  PORT: (text) => (/^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 65535 ? Number(text) : null),
  // one or more website addresses, separated by commas
  CORS_ORIGIN: (text) => {
    const origins = text.split(',').map((origin) => origin.trim());
    return origins.every(isOrigin) ? origins : null;
  },
};

// 'https://example.com' is an origin, but '*' and 'https://example.com/path' are not
function isOrigin(text) {
  return /^https?:\/\//.test(text) && URL.canParse(text) && new URL(text).origin === text;
}

// Throws an error that names the bad settings but never shows their values
export function readConfig(env) {
  const values = {};
  for (const [name, parse] of Object.entries(SETTINGS)) values[name] = parse(env[name] ?? '');

  const bad = Object.keys(values).filter((name) => values[name] === null);
  if (bad.length) throw new Error(`Missing or invalid settings: ${bad.join(', ')}`);

  return { port: values.PORT, corsOrigins: values.CORS_ORIGIN };
}
