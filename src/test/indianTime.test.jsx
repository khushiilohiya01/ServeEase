import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { addDays, firstOpenSlot, isSlotInPast, slotToISO, toDateKey } from '../lib/dates';
import { formatDateTime } from '../lib/formatters';
import { TIME_SLOTS } from '../lib/constants';

// 1:00 am on 5 November in India, but still 4 November in New York and in UTC
const NOW = new Date('2026-11-04T19:30:00Z');
const TEN_AM = '10:00 AM - 12:00 PM';
const NOTE = 'Times are in Indian time (IST)';

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const click = async (name) => fireEvent.click(await screen.findByRole('button', { name }));
const newestBooking = async () => (await apiRequest('/bookings')).data[0];

async function openPage(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { BookingWizardPage } = await import('../features/booking/BookingWizardPage');
  const { BookingDetailPage } = await import('../features/bookings/BookingDetailPage');
  const { CartCheckoutPage } = await import('../features/checkout/CartCheckoutPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/booking/:serviceId" element={<BookingWizardPage />} />
            <Route path="/bookings/:bookingId" element={<BookingDetailPage />} />
            <Route path="/checkout" element={<CartCheckoutPage />} />
            <Route path="*" element={<p>Next page</p>} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each([
  ['Asia/Kolkata', -330],
  ['America/New_York', 300],
  ['UTC', 0],
])('for a visitor in %s', (zone, novemberOffset) => {
  // only the date is faked, so waiting for the page still works
  beforeEach(async () => {
    vi.stubEnv('TZ', zone);
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    expect(new Date().getTimezoneOffset()).toBe(novemberOffset); // the zone really changed
    localStorage.clear();
    vi.resetModules();
    ({ apiRequest } = await import('../lib/apiClient'));
    await send('POST', '/auth/login', { email: 'rahul.sharma@example.com', password: 'demopassword' });
  });

  it('today and the earliest slot follow the date in India', () => {
    expect(toDateKey()).toBe('2026-11-05');
    expect(firstOpenSlot(TIME_SLOTS)).toEqual({ date: '2026-11-05', slot: TIME_SLOTS[0] });

    const afterLastSlot = new Date('2026-11-05T12:30:00Z'); // 6:00 pm in India
    expect(firstOpenSlot(TIME_SLOTS, afterLastSlot)).toEqual({ date: '2026-11-06', slot: TIME_SLOTS[0] });
  });

  it('a slot starts at that time in India, and is saved in UTC', () => {
    expect(slotToISO('2026-11-05', TEN_AM)).toBe('2026-11-05T04:30:00.000Z');
    expect(isSlotInPast('2026-11-05', TEN_AM, new Date('2026-11-05T04:29:59Z'))).toBe(false);
    expect(isSlotInPast('2026-11-05', TEN_AM, new Date('2026-11-05T04:30:00Z'))).toBe(true);
  });

  it('booking times are shown in Indian time', () => {
    expect(formatDateTime('2026-11-04T19:30:00Z')).toMatch(/^5 Nov 2026, 0?1:00 am$/i);
  });

  it('no day is skipped or repeated when clocks change', () => {
    // 11:45 pm in India, a week before New York's clocks go back
    const lateEvening = new Date('2026-10-25T18:15:00Z');
    const days = Array.from({ length: 14 }, (_, i) => toDateKey(addDays(lateEvening, i)));
    expect(days).toEqual([
      '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31',
      '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07',
    ]);
  });

  it('the booking form starts today in India and saves the slot chosen', async () => {
    await openPage('/booking/tap-leaking');
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    const days = screen.getAllByRole('button', { name: /\d+\s*nov$/i }).map((day) => day.textContent);
    expect(days.slice(0, 3)).toEqual(['Today5Nov', 'Tomorrow6Nov', 'Sat7Nov']);

    await click(/^tomorrow/i);
    await click(TEN_AM);
    await click('Continue to Address');
    await click('Review Booking');
    await click('Proceed to Checkout');
    expect(await screen.findByText('Next page')).toBeInTheDocument();
    expect((await newestBooking()).scheduled_at).toBe('2026-11-06T04:30:00.000Z');
  });

  it('cart checkout allows today in India at the earliest and saves the slot chosen', async () => {
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 },
    ]));
    await openPage('/checkout');
    await screen.findByText(/Flat 402/);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    const date = document.querySelector('input[type="date"]');
    expect(date).toHaveAttribute('min', '2026-11-05');
    expect(date).toHaveValue('2026-11-05');

    await click(TEN_AM);
    await click('Confirm booking');
    expect(await screen.findByText('Next page')).toBeInTheDocument();
    expect((await newestBooking()).scheduled_at).toBe('2026-11-05T04:30:00.000Z');
  });

  it('rescheduling uses and shows Indian time', async () => {
    await openPage('/bookings/SE-26K701');
    await click('Reschedule');
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^today/i })).toHaveTextContent('Today5Nov');

    await click(/^tomorrow/i);
    await click(TEN_AM);
    await click('Confirm Reschedule');
    await waitFor(() => expect(screen.getByText(/^6 Nov 2026, 10:00 am$/i)).toBeInTheDocument());
    const { data } = await apiRequest('/bookings/SE-26K701');
    expect(data.scheduled_at).toBe('2026-11-06T04:30:00.000Z');
  });

  it('every demo booking starts at a real slot', async () => {
    const { data: bookings } = await apiRequest('/bookings');
    expect(bookings).toHaveLength(2);
    for (const { scheduled_at } of bookings) {
      const slotStarts = TIME_SLOTS.map((slot) => slotToISO(toDateKey(new Date(scheduled_at)), slot));
      expect(slotStarts).toContain(new Date(scheduled_at).toISOString());
    }
  });
});
