import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp({ corsOrigins: ['http://localhost:5173'] });

let mockRequest;

// the mock store expects a browser, so give it an empty localStorage
beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  ({ handleMockRequest: mockRequest } = await import('../../src/lib/mock/handleMockRequest.js'));
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('GET /services', () => {
  it.each([
    ['everything', '', 52],
    ['a name', '?q=tap', null],
    ['a problem', '?q=ac+not+cooling', null],
    ['capitals and extra spaces', '?q=%20%20AC%20%20not%20cooling%20', null],
    ['words in another order', '?q=cooling+ac', null],
    ['nothing found', '?q=zzzz', 0],
    ['an empty search', '?q=&sort=recommended', 52],
    ['a category', '?category=cleaning', null],
    ['every category', '?category=all&room=all', 52],
    ['an unknown category', '?category=home_cleaning', 0],
    ['a room', '?room=kitchen', null],
    ['cheapest first', '?sort=price_asc', 52],
    ['dearest first', '?sort=price_desc', 52],
    ['popular first', '?sort=popular', 52],
    ['quickest first', '?sort=duration_asc', 52],
    ['an unknown sort', '?sort=random', 52],
    ['all of them together', '?q=clean&category=cleaning&room=bathroom&sort=price_desc', null],
  ])('returns the same as the mock for %s', async (_name, query, count) => {
    const res = await request(app).get(`/services${query}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockRequest(`/services${query}`));
    if (count === null) expect(res.body.data.length).toBeGreaterThan(0);
    else expect(res.body.data).toHaveLength(count);
  });

  it.each([
    ['a repeated value', '?q=tap&q=ac', 'q'],
    ['a very long search', `?q=${'a'.repeat(101)}`, 'q'],
    ['a filter it does not know', '?user_id=1', 'user_id'],
  ])('refuses %s', async (_name, query, field) => {
    const res = await request(app).get(`/services${query}`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: expect.any(String), errors: { [field]: expect.any(String) } });
  });
});

describe('GET /services/:id', () => {
  it('returns every service the same as the mock', async () => {
    for (const { id } of mockRequest('/services').data) {
      const res = await request(app).get(`/services/${id}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockRequest(`/services/${id}`));
    }
  });

  it('answers an unknown service with 404, like the mock', async () => {
    const res = await request(app).get('/services/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: 'Service not found', errors: null });
    expect(() => mockRequest('/services/nope')).toThrow(expect.objectContaining({ status: 404, message: 'Service not found' }));
  });
});
