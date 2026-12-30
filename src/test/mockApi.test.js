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
    const { data } = await post('/bookings', { service_id: 'tap-leaking', address_id: 1, scheduled_at: '2099-01-01T10:00:00.000Z' });
    expect(data.service_id).toBe('tap-leaking');
  });

  it('prices from the catalogue and ignores totals sent by the client', async () => {
    const { data } = await post('/bookings', {
      service_id: 'ac-service-jet-wash',
      address_id: 1,
      custom_total: 1,
      scheduled_at: '2099-01-01T10:00:00.000Z',
    });
    expect(data.subtotal).toBe(599);
    expect(data.tax_amount).toBe(30);
    expect(data.total_amount).toBe(599 + 30 + 49);
  });

  it('refuses to book without an address instead of inventing one', async () => {
    await expect(post('/bookings', { service_id: 'tap-leaking', address_id: 999, scheduled_at: '2099-01-01T10:00:00.000Z' })).rejects.toThrow(/address/i);
  });

  it.each([
    [undefined, 'Please choose a valid date and time.'],
    [null, 'Please choose a valid date and time.'],
    ['tomorrow', 'Please choose a valid date and time.'],
    ['2099-02-31T10:00:00.000Z', 'Please choose a valid date and time.'],
    ['2020-01-01T10:00:00.000Z', 'That time has already passed. Please choose a later one.'],
  ])('refuses to book for the time %j and saves nothing', async (scheduled_at, message) => {
    const custom_address = { line1: '12 Hill Road', city: 'Mumbai', state: 'Maharashtra', postal_code: '400050' };
    await expect(post('/bookings', { service_id: 'tap-leaking', custom_address, scheduled_at }))
      .rejects.toMatchObject({ status: 400, message });
    expect((await apiRequest('/bookings')).data).toHaveLength(2);
    expect((await apiRequest('/addresses')).data).toHaveLength(2);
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

describe('mock api: rescheduling a booking', () => {
  const CONFIRMED = 'SE-26K701';
  const COMPLETED = 'SE-26K702';
  const hoursFromNow = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const update = (id, fields) => apiRequest(`/bookings/${id}`, { method: 'PATCH', body: JSON.stringify(fields) });
  const getBooking = async (id) => structuredClone((await apiRequest(`/bookings/${id}`)).data);

  // the request must fail with this status and message, and leave the booking as it was
  async function expectRejected(id, fields, status, message) {
    const before = await getBooking(id);
    await expect(update(id, fields)).rejects.toMatchObject({ status, message });
    expect(await getBooking(id)).toEqual(before);
  }

  it('moves pending and confirmed bookings to a later time', async () => {
    const { data: pending } = await post('/bookings', {
      service_id: 'tap-leaking', address_id: 1, scheduled_at: hoursFromNow(24),
    });
    for (const [id, status] of [[pending.id, 'pending'], [CONFIRMED, 'confirmed']]) {
      const scheduled_at = hoursFromNow(48);
      await update(id, { scheduled_at });
      expect(await getBooking(id)).toMatchObject({ status, scheduled_at });
    }
  });

  it('is refused for cancelled and completed bookings', async () => {
    await update(CONFIRMED, { status: 'cancelled' });
    const fields = { scheduled_at: hoursFromNow(48), notes: 'new note' };
    await expectRejected(CONFIRMED, fields, 409, "This booking is cancelled, so it can't be rescheduled.");
    await expectRejected(COMPLETED, fields, 409, "This booking is completed, so it can't be rescheduled.");
  });

  it.each([['tomorrow'], [''], [null], [5], ['2099-13-01T10:00:00.000Z'], ['2099-02-31T10:00:00.000Z']])(
    'is refused for the invalid date %j',
    async (scheduled_at) => {
      await expectRejected(CONFIRMED, { scheduled_at }, 400, 'Please choose a valid date and time.');
    }
  );

  it('is refused for a time that has passed', async () => {
    await expectRejected(CONFIRMED, { scheduled_at: hoursFromNow(-1) }, 400,
      'That time has already passed. Please choose a later one.');
  });

  it('changes nothing when one part of a request is refused', async () => {
    await expectRejected(CONFIRMED, { status: 'cancelled', scheduled_at: 'tomorrow', notes: 'new note' }, 400,
      'Please choose a valid date and time.');
  });
});
