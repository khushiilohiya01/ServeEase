import { describe, it, expect } from 'vitest';
import { readConfig, readDatabaseConfig } from '../src/config.js';

const DATABASE = { DB_HOST: 'localhost', DB_PORT: '3306', DB_NAME: 'shop', DB_USER: 'shop_app', DB_PASSWORD: 'p#ss word' };
const VALID = { PORT: '4000', CORS_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'x'.repeat(32), ...DATABASE };
const DATABASE_CONFIG = { host: 'localhost', port: 3306, database: 'shop', user: 'shop_app', password: 'p#ss word' };

describe('settings', () => {
  it('reads every setting', () => {
    expect(readConfig(VALID)).toEqual({
      port: 4000, corsOrigins: ['http://localhost:5173'], jwtSecret: 'x'.repeat(32), trustProxy: 0, database: DATABASE_CONFIG,
    });
    expect(readConfig({ ...VALID, CORS_ORIGIN: 'http://localhost:5173, https://shop.example' }).corsOrigins)
      .toEqual(['http://localhost:5173', 'https://shop.example']);
  });

  it('trusts no proxy unless TRUST_PROXY says how many', () => {
    expect(readConfig({ ...VALID, TRUST_PROXY: '' }).trustProxy).toBe(0);
    expect(readConfig({ ...VALID, TRUST_PROXY: '1' }).trustProxy).toBe(1);
  });

  it('can read the database settings alone', () => {
    expect(readDatabaseConfig(DATABASE)).toEqual(DATABASE_CONFIG);
    expect(() => readDatabaseConfig({})).toThrow('Missing or invalid settings: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD');
  });

  it('names every missing setting', () => {
    expect(() => readConfig({}))
      .toThrow('Missing or invalid settings: PORT, CORS_ORIGIN, JWT_SECRET, DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD');
  });

  it.each([
    ['PORT', 'secret-value'],
    ['PORT', '0'],
    ['PORT', '65536'],
    ['PORT', '40.5'],
    ['CORS_ORIGIN', '*'],
    ['CORS_ORIGIN', 'null'],
    ['CORS_ORIGIN', 'localhost:5173'],
    ['CORS_ORIGIN', 'https://shop.example/path'],
    ['CORS_ORIGIN', 'https://shop.example,'],
    ['JWT_SECRET', ''],
    ['JWT_SECRET', 'x'.repeat(31)],
    ['TRUST_PROXY', 'true'], // would trust every address, even a faked one
    ['TRUST_PROXY', '-1'],
    ['DB_PORT', 'secret-value'],
    ['DB_HOST', ''],
    ['DB_NAME', ''],
    ['DB_USER', ''],
    ['DB_PASSWORD', ''],
  ])('refuses %s=%s without repeating the value', (name, value) => {
    // the whole message, so the value can't be in it
    expect(() => readConfig({ ...VALID, [name]: value })).toThrow(new Error(`Missing or invalid settings: ${name}`));
  });
});
