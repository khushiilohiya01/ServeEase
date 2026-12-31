import { it, expect, beforeEach, afterEach, vi } from 'vitest';

async function request(apiAddress) {
  vi.stubEnv('VITE_API_BASE_URL', apiAddress);
  vi.resetModules();
  const { apiRequest } = await import('../lib/apiClient');
  return apiRequest('/services/tap-leaking');
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('uses only the mock store when there is no API address', async () => {
  const { data } = await request('');
  expect(data.id).toBe('tap-leaking');
  expect(fetch).not.toHaveBeenCalled();
});

it('never answers from the mock store when the API is down, even with the old setting on', async () => {
  vi.stubEnv('VITE_ENABLE_MOCK_FALLBACK', 'true');
  await expect(request('https://api.example.test')).rejects.toMatchObject({ status: 503 });
  expect(fetch).toHaveBeenCalledTimes(1);
});
