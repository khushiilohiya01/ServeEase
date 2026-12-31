import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { execPath } from 'node:process';
import { it, expect } from 'vitest';

// files the API server will import too, so they must work without Vite, a browser or npm packages
const SHARED_FILES = [
  'src/data/servicesData.js',
  'src/lib/apiError.js',
  'src/lib/bookings.js',
  'src/lib/catalogue.js',
  'src/lib/constants.js',
  'src/lib/dates.js',
  'src/lib/payments.js',
  'src/lib/pricing.js',
  'src/lib/slots.js',
];

it('plain Node can load every shared file', () => {
  const code = SHARED_FILES.map((file) => `await import('./${file}');`).join('');
  expect(() => execFileSync(execPath, ['--input-type=module', '-e', code], { stdio: 'pipe' })).not.toThrow();
});

it.each(SHARED_FILES)('%s uses only shared files and no browser APIs', (file) => {
  const code = readFileSync(file, 'utf8');
  for (const [, path] of code.matchAll(/from '(.+)'/g)) {
    expect(SHARED_FILES.map((shared) => resolve(shared))).toContain(resolve(dirname(file), path));
  }
  expect(code).not.toMatch(/\b(localStorage|sessionStorage|import\.meta|window\.|document\.|navigator\.)/);
});
