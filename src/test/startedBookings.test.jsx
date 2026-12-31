import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { addDays } from '../lib/dates';

const TODAY = new Date('2027-06-15T10:00:00+05:30');
const TOMORROW = addDays(TODAY, 1).toISOString();
const NEXT_WEEK = addDays(TODAY, 7).toISOString();
const NO_CHANGES = "This visit's slot has already started, so it can't be cancelled or rescheduled.";
const NO_PAYMENT = "This booking's slot has already started. Reschedule it to a later one first.";

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const getBooking = async (id) => structuredClone((await apiRequest(`/bookings/${id}`)).data);
const update = (id, fields) => send('PATCH', `/bookings/${id}`, fields);
const startPayment = (id) => send('POST', '/payments/checkout-session', { booking_id: id });
const confirmPayment = (id, order_id) => send('POST', '/payments/confirm', { booking_id: id, order_id });
const click = async (name) => fireEvent.click(await screen.findByRole('button', { name }));
const button = (name) => screen.queryByRole('button', { name });

// books tomorrow's visit, which starts when startSlot is called
async function book(payment_method) {
  const { data } = await send('POST', '/bookings', {
    service_id: 'tap-leaking', address_id: 1, scheduled_at: TOMORROW, payment_method,
  });
  return data.id;
}
const bookConfirmed = () => book('pay_after_service');
const startSlot = () => vi.setSystemTime(new Date(TOMORROW));

async function expectRefused(id, request, message) {
  const before = await getBooking(id);
  await expect(request()).rejects.toMatchObject({ status: 409, message });
  expect(await getBooking(id)).toEqual(before);
}

async function openPage(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { BookingDetailPage } = await import('../features/bookings/BookingDetailPage');
  const { BookingSuccessPage } = await import('../features/checkout/BookingSuccessPage');
  const { CheckoutPage } = await import('../features/checkout/CheckoutPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/bookings/:bookingId" element={<BookingDetailPage />} />
          <Route path="/checkout/:bookingId" element={<CheckoutPage />} />
          <Route path="/booking-success/:bookingId" element={<BookingSuccessPage />} />
        </Routes>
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

describe('a confirmed booking whose slot has started', () => {
  it('cannot be cancelled or rescheduled', async () => {
    const id = await bookConfirmed();
    startSlot();
    await expectRefused(id, () => update(id, { status: 'cancelled' }), NO_CHANGES);
    await expectRefused(id, () => update(id, { scheduled_at: NEXT_WEEK }), NO_CHANGES);
  });

  it('can still be paid', async () => {
    const id = await bookConfirmed();
    startSlot();
    await openPage(`/checkout/${id}`);
    await click(/confirm & authorize/i);
    await screen.findByText(/you're all booked/i);
    expect(await getBooking(id)).toMatchObject({ status: 'confirmed', payment: { status: 'succeeded' } });
  });

  it('says why its page has no cancel or reschedule', async () => {
    const id = await bookConfirmed();
    startSlot();
    await openPage(`/bookings/${id}`);
    expect(await screen.findByText(NO_CHANGES)).toBeInTheDocument();
    expect(button('Reschedule')).not.toBeInTheDocument();
    expect(button('Cancel Booking')).not.toBeInTheDocument();
  });

  it('loses those buttons if the slot starts while the page is open', async () => {
    const id = await bookConfirmed();
    await openPage(`/bookings/${id}`);
    await click('Cancel Booking');
    startSlot();
    await click('Yes, Cancel Booking');
    expect(await screen.findByText(NO_CHANGES)).toBeInTheDocument();
    expect(button('Cancel Booking')).not.toBeInTheDocument();
    expect((await getBooking(id)).status).toBe('confirmed');
  });
});

describe('a pending booking whose slot has started', () => {
  it('cannot be paid or confirmed until it is rescheduled', async () => {
    const id = await book();
    const { order_id } = (await startPayment(id)).data;
    startSlot();
    await expectRefused(id, () => startPayment(id), NO_PAYMENT);
    await expectRefused(id, () => confirmPayment(id, order_id), NO_PAYMENT);
    await expectRefused(id, () => send('POST', '/payments/pay-after-service', { booking_id: id }), NO_PAYMENT);

    await update(id, { scheduled_at: NEXT_WEEK });
    await confirmPayment(id, order_id);
    expect((await getBooking(id)).status).toBe('confirmed');
  });

  it('can still be cancelled', async () => {
    const id = await book();
    startSlot();
    await update(id, { status: 'cancelled' });
    expect((await getBooking(id)).status).toBe('cancelled');
  });

  it('says why its page has no payment, and offers it again after rescheduling', async () => {
    const id = await book();
    startSlot();
    await openPage(`/bookings/${id}`);
    expect(await screen.findByText(NO_PAYMENT)).toBeInTheDocument();
    expect(button('Pay now')).not.toBeInTheDocument();
    expect(button('Cancel Booking')).toBeInTheDocument();

    await click('Reschedule');
    await click('Confirm Reschedule');
    expect(await screen.findByRole('button', { name: 'Pay now' })).toBeInTheDocument();
    expect(screen.queryByText(NO_PAYMENT)).not.toBeInTheDocument();
  });

  it('cannot be paid from checkout, which leads back to the booking', async () => {
    const id = await book();
    startSlot();
    await openPage(`/checkout/${id}`);
    expect(await screen.findByText(NO_PAYMENT)).toBeInTheDocument();
    expect(screen.queryByText('Pay for your booking')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View booking' })).toHaveAttribute('href', `/bookings/${id}`);
  });

  it('stops checkout if the slot starts while it is open', async () => {
    const id = await book();
    await openPage(`/checkout/${id}`);
    await screen.findByText('Pay for your booking');
    startSlot();
    await click(/confirm & authorize/i);
    expect(await screen.findByText(NO_PAYMENT)).toBeInTheDocument();
    expect((await getBooking(id)).status).toBe('pending');
  });
});
