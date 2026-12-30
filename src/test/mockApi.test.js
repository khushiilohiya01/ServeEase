import { describe, it, expect, beforeEach, vi } from 'vitest';

let apiRequest;

async function login() {
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
}

const post = (path, body) => apiRequest(path, { method: 'POST', body: JSON.stringify(body) });

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  await login();
});

describe('mock api: response shapes', () => {
  it('returns services exactly in the catalogue shape', async () => {
    const { data } = await apiRequest('/services/ac-service-jet-wash');
    expect(data).toMatchObject({ durationMins: 45, pricing: { kind: 'fixed', price: 599 } });
    expect(data.includes.length).toBeGreaterThan(0);
    for (const oldField of ['duration_minutes', 'inclusions', 'base_price', 'image_url', 'slug']) {
      expect(data).not.toHaveProperty(oldField);
    }
  });

  it('filters by the real category ids only', async () => {
    const { data: cleaning } = await apiRequest('/services?category=cleaning');
    expect(cleaning.length).toBeGreaterThan(0);
    expect(cleaning.every((s) => s.category === 'cleaning')).toBe(true);

    const { data: oldAlias } = await apiRequest('/services?category=home_cleaning');
    expect(oldAlias).toEqual([]);
  });

  it('never sends the password back', async () => {
    const { data: me } = await apiRequest('/auth/me');
    expect(me.email).toBe('rahul.sharma@example.com');
    expect(me).not.toHaveProperty('password');

    const { data: login } = await post('/auth/login', { email: 'rahul.sharma@example.com', password: 'demopassword' });
    expect(login.token).toBeTruthy();
    expect(login.user).not.toHaveProperty('password');
  });

  it('wraps every response in { data }', async () => {
    const { data: logout } = await post('/auth/logout', {});
    expect(logout).toBeNull();
    await expect(apiRequest('/addresses')).rejects.toThrow(/sign in/i);
  });
});

describe('mock api: bookings', () => {
  it('books the service that was actually picked', async () => {
    const { data } = await post('/bookings', { service_id: 'tap-leaking', address_id: 1 });
    expect(data.service_id).toBe('tap-leaking');
  });

  it('prices from the catalogue and ignores totals sent by the client', async () => {
    const { data } = await post('/bookings', {
      service_id: 'ac-service-jet-wash',
      address_id: 1,
      custom_total: 1,
    });
    expect(data.subtotal).toBe(599);
    expect(data.tax_amount).toBe(30);
    expect(data.total_amount).toBe(599 + 30 + 49);
  });

  it('refuses to book without an address instead of inventing one', async () => {
    await expect(post('/bookings', { service_id: 'tap-leaking', address_id: 999 })).rejects.toThrow(/address/i);
  });

  it('can open the seeded bookings that use string ids', async () => {
    const { data } = await apiRequest('/bookings/SE-26K701');
    expect(data.id).toBe('SE-26K701');
  });

  it("does not return another user's booking", async () => {
    await apiRequest('/auth/logout', { method: 'POST' });
    await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alex.rivera@example.com', password: 'demo1234' }),
    });
    await expect(apiRequest('/bookings/SE-26K701')).rejects.toThrow(/not found/i);
  });
});
