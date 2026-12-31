import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { addDays } from '../lib/dates';

const TODAY = new Date('2027-06-15T09:00:00+05:30');

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });

async function book(daysFromToday, payment_method) {
  vi.setSystemTime(Date.now() + 60_000); // booking ids come from the clock
  const { data } = await send('POST', '/bookings', {
    service_id: 'tap-leaking', address_id: 1, scheduled_at: addDays(TODAY, daysFromToday).toISOString(), payment_method,
  });
  return data.id;
}

async function openDashboard() {
  const { AuthProvider } = await import('../context/AuthContext');
  const { DashboardPage } = await import('../features/dashboard/DashboardPage');
  render(
    <MemoryRouter>
      <AuthProvider>
        <DashboardPage />
      </AuthProvider>
    </MemoryRouter>
  );
}

// only the date is faked, so waiting for the page still works
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: TODAY });
  localStorage.clear();
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  await send('POST', '/auth/login', { email: 'rahul.sharma@example.com', password: 'demopassword' });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('upcoming bookings on the dashboard', () => {
  it('are the future ones only, with the soonest as the next appointment', async () => {
    const past = await book(1, 'pay_after_service');
    const soonest = await book(5);
    await book(20, 'pay_after_service');
    vi.setSystemTime(addDays(TODAY, 4));

    await openDashboard();
    const card = (await screen.findByText('Next Appointment')).parentElement;
    expect(card).toHaveTextContent(`#${soonest}`);
    expect(screen.getByText('Active schedule').parentElement).toHaveTextContent(/^2Active schedule$/);
    expect((await apiRequest(`/bookings/${past}`)).data.status).toBe('confirmed');
  });
});

describe('the demo booking', () => {
  it('is three days away, and was booked and paid for before today', async () => {
    const { data: booking } = await apiRequest('/bookings/SE-26K701');
    expect(new Date(booking.scheduled_at)).toEqual(new Date('2027-06-18T10:00:00+05:30'));

    const bookedAt = new Date(booking.created_at);
    const paidAt = new Date(booking.payment.created_at);
    expect(bookedAt).toEqual(addDays(TODAY, -2));
    expect(paidAt - bookedAt).toBe(2 * 60_000);
    expect(booking.updated_at).toBe(booking.payment.created_at);

    await openDashboard();
    expect((await screen.findByText('Next Appointment')).parentElement).toHaveTextContent('#SE-26K701');
  });
});
