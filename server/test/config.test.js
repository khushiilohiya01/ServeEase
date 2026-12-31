import { describe, it, expect } from 'vitest';
import { readConfig } from '../src/config.js';

const VALID = { PORT: '4000', CORS_ORIGIN: 'http://localhost:5173' };

describe('settings', () => {
  it('reads the port and the allowed origins', () => {
    expect(readConfig(VALID)).toEqual({ port: 4000, corsOrigins: ['http://localhost:5173'] });
    expect(readConfig({ ...VALID, CORS_ORIGIN: 'http://localhost:5173, https://shop.example' }).corsOrigins)
      .toEqual(['http://localhost:5173', 'https://shop.example']);
  });

  it('names every missing setting', () => {
    expect(() => readConfig({})).toThrow('Missing or invalid settings: PORT, CORS_ORIGIN');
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
  ])('refuses %s=%s without repeating the value', (name, value) => {
    // the whole message, so the value can't be in it
    expect(() => readConfig({ ...VALID, [name]: value })).toThrow(new Error(`Missing or invalid settings: ${name}`));
  });
});
