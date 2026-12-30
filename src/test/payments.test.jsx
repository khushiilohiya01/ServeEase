import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const getBooking = async (id) => (await apiRequest(`/bookings/${id}`)).data;
const book = async (fields) => (await send('POST', '/bookings', { service_id: 'tap-leaking', address_id: 1, ...fields })).data;
const click = async (name) => fireEvent.click(await screen.findByRole('button', { name }));

async function restartApp() {
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
}

beforeEach(async () => {
  localStorage.clear();
  await restartApp();
  await send('POST', '/auth/login', { email: 'rahul.sharma@example.com', password: 'demopassword' });
});

afterEach(cleanup);

async function openPage(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { CartCheckoutPage } = await import('../features/checkout/CartCheckoutPage');
  const { CheckoutPage } = await import('../features/checkout/CheckoutPage');
  const { BookingSuccessPage } = await import('../features/checkout/BookingSuccessPage');
  const { BookingDetailPage } = await import('../features/bookings/BookingDetailPage');
  const { BookingsListPage } = await import('../features/bookings/BookingsListPage');
  const { DashboardPage } = await import('../features/dashboard/DashboardPage');
  const { PaymentsPage } = await import('../features/payments/PaymentsPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/checkout" element={<CartCheckoutPage />} />
            <Route path="/checkout/:bookingId" element={<CheckoutPage />} />
            <Route path="/booking-success/:bookingId" element={<BookingSuccessPage />} />
            <Route path="/bookings" element={<BookingsListPage />} />
            <Route path="/bookings/:bookingId" element={<BookingDetailPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/payments" element={<PaymentsPage />} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('pay after service', () => {
  it('confirms the booking from checkout and keeps the payment pending', async () => {
    const { id } = await book();
    await openPage(`/checkout/${id}`);
    fireEvent.click(await screen.findByText('Pay after the job'));
    await click(/confirm/i);
    await screen.findByText(/you're all booked/i);

    const booking = await getBooking(id);
    expect(booking.status).toBe('confirmed');
    expect(booking.payment).toMatchObject({ status: 'pending' });
    expect(booking.payment).not.toHaveProperty('provider_payment_id');
    const { data: payments } = await apiRequest('/payments');
    expect(payments.some((p) => p.booking_id === id)).toBe(false);
  });

  it('follows the same rule from cart checkout', async () => {
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 },
    ]));
    await openPage('/checkout');
    await screen.findByText(/Flat 402/);
    await click('Confirm booking');
    await screen.findByText(/you're all booked/i);

    const { data: [booking] } = await apiRequest('/bookings');
    expect(booking).toMatchObject({ status: 'confirmed', payment: { status: 'pending' } });
  });

  it('still records a successful payment when paying online', async () => {
    const { id } = await book();
    expect(await getBooking(id)).toMatchObject({ status: 'pending', payment: { status: 'pending' } });
    await openPage(`/checkout/${id}`);
    await click(/confirm & authorize/i);
    await screen.findByText(/you're all booked/i);
    expect(await getBooking(id)).toMatchObject({ status: 'confirmed', payment: { status: 'succeeded', amount: 184 } });
  });

  it('gives bookings saved without a payment a pending one', async () => {
    const { id } = await book();
    const saved = JSON.parse(localStorage.getItem('serveease_mock_bookings'));
    localStorage.setItem('serveease_mock_bookings', JSON.stringify(saved.map((b) => (b.id === id ? { ...b, payment: null } : b))));
    await restartApp();
    expect((await getBooking(id)).payment).toMatchObject({ booking_id: id, status: 'pending' });
  });
});
