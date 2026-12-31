import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PAYMENT_PROMISE } from '../lib/constants';
import { addDays, slotToISO, toDateKey } from '../lib/dates';
import { slotInDays } from './slotInDays';

const PAID_BOOKING = 'SE-26K701';
const COMPLETED_BOOKING = 'SE-26K702';
const QUOTE_SERVICE = 'pigeon-net-installation'; // priced on site, so the booking total is 0

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const getBooking = async (id) => (await apiRequest(`/bookings/${id}`)).data;
const book = async (fields) => (await send('POST', '/bookings', {
  service_id: 'tap-leaking', address_id: 1, scheduled_at: slotInDays(7), ...fields,
})).data;
const startPayment = async (id) => (await send('POST', '/payments/checkout-session', { booking_id: id })).data;
const confirmPayment = (id, order_id) => send('POST', '/payments/confirm', { booking_id: id, order_id });
const payOnline = async (id) => confirmPayment(id, (await startPayment(id)).order_id);
const payAfter = (id) => send('POST', '/payments/pay-after-service', { booking_id: id });
const setStatus = (id, status) => send('PATCH', `/bookings/${id}`, { status });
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

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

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

describe('cancelled and completed bookings', () => {
  // customers can't complete a booking, so use the seeded one
  const getFinishedBooking = async (status) => {
    if (status === 'completed') return COMPLETED_BOOKING;
    const { id } = await book({ payment_method: 'pay_after_service' });
    await setStatus(id, status);
    return id;
  };

  it.each(['cancelled', 'completed'])('cannot be paid once %s', async (status) => {
    const id = await getFinishedBooking(status);
    const message = `This booking is ${status}, so it can't be paid.`;
    await expect(send('POST', '/payments/checkout-session', { booking_id: id })).rejects.toThrow(message);
    await expect(confirmPayment(id, 'ord_1')).rejects.toThrow(message);
    await expect(payAfter(id)).rejects.toThrow(message);
    expect((await getBooking(id)).status).toBe(status);
  });

  it.each(['cancelled', 'completed'])('show a message instead of the payment form when %s', async (status) => {
    const id = await getFinishedBooking(status);
    await openPage(`/checkout/${id}`);
    expect(await screen.findByText(`This booking is ${status}, so it can't be paid.`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm/i })).not.toBeInTheDocument();
  });

  it('cannot change to another status', async () => {
    const { id } = await book();
    await expect(setStatus(id, 'confirmed')).rejects.toThrow("A pending booking can't be changed to confirmed.");
    await setStatus(id, 'cancelled');
    await expect(setStatus(id, 'confirmed')).rejects.toThrow("A cancelled booking can't be changed to confirmed.");
    await expect(setStatus(COMPLETED_BOOKING, 'cancelled')).rejects.toThrow("A completed booking can't be changed to cancelled.");
  });

  it.each([
    ['pending', undefined],
    ['confirmed', 'pay_after_service'],
  ])('cannot be reached by a customer completing a %s booking', async (status, payment_method) => {
    const { id } = await book({ payment_method });
    await expect(setStatus(id, 'completed')).rejects.toMatchObject({
      status: 409,
      message: `A ${status} booking can't be changed to completed.`,
    });
    expect((await getBooking(id)).status).toBe(status);
  });
});

describe('payment details', () => {
  it('are never sent by the checkout page, only the booking and the order it was given', async () => {
    const booking = await book();
    const sent = [];
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example');
    vi.stubGlobal('fetch', vi.fn(async (url, { method = 'GET', body }) => {
      const path = url.replace('https://api.example', '');
      if (method === 'POST') sent.push([path, JSON.parse(body)]);
      const data = {
        '/auth/me': { id: 1, full_name: 'Rahul Sharma' },
        [`/bookings/${booking.id}`]: sent.length ? { ...booking, status: 'confirmed' } : booking,
        '/payments/checkout-session': { booking_id: booking.id, order_id: 'ord_from_server' },
      }[path];
      return new Response(JSON.stringify({ data: data ?? null }));
    }));
    await restartApp();
    await openPage(`/checkout/${booking.id}`);
    await click(/confirm & authorize/i);
    await screen.findByText(/you're all booked/i);
    expect(sent).toEqual([
      ['/payments/checkout-session', { booking_id: booking.id }],
      ['/payments/confirm', { booking_id: booking.id, order_id: 'ord_from_server' }],
    ]);
  });

  it('are created by the store, whatever the request says', async () => {
    const { id } = await book();
    const { order_id, ...session } = await startPayment(id);
    expect(session).toEqual({ booking_id: id, amount: 184, currency: 'INR' });
    const { data } = await send('POST', '/payments/confirm', {
      booking_id: id, order_id, provider: 'my_bank', payment_id: 'pay_mine', amount: 1,
    });
    expect(data.payment).toMatchObject({ provider: 'simulated_card', provider_order_id: order_id, amount: 184, status: 'succeeded' });
    expect(data.payment.provider_payment_id).toMatch(/^pay_/);
    expect(data.payment.provider_payment_id).not.toBe('pay_mine');
  });

  it('keep the same order until the booking is paid', async () => {
    const { id } = await book();
    const first = await startPayment(id);
    await new Promise((resolve) => setTimeout(resolve, 5)); // ids come from the clock
    expect(await startPayment(id)).toEqual(first);
    await restartApp(); // reloading the page keeps it too
    expect(await startPayment(id)).toEqual(first);
  });

  it.each([undefined, null, 'ord_wrong'])('are refused for the order %s', async (order_id) => {
    const { id } = await book();
    const refused = { status: 409, message: "This payment doesn't match your booking. Please try again." };
    await expect(confirmPayment(id, order_id)).rejects.toMatchObject(refused); // before any order exists
    await startPayment(id);
    await expect(confirmPayment(id, order_id)).rejects.toMatchObject(refused);
    expect(await getBooking(id)).toMatchObject({ status: 'pending', payment: { status: 'pending' } });
  });

  it('show a simulated card on the booking and payments pages', async () => {
    const { id } = await book();
    await payOnline(id);
    await openPage(`/bookings/${id}`);
    expect(await screen.findByText('simulated card')).toBeInTheDocument();
    cleanup();
    await openPage('/payments');
    expect(await screen.findAllByText('simulated card')).toHaveLength(3); // and the two demo payments
  });
});

describe('paying twice', () => {
  it('keeps the first payment', async () => {
    const { id } = await book();
    const { order_id } = await startPayment(id);
    const { data: first } = await confirmPayment(id, order_id);
    await new Promise((resolve) => setTimeout(resolve, 5)); // ids come from the clock
    const { data: second } = await confirmPayment(id, order_id);
    expect(second.payment).toEqual(first.payment);

    const { data: payments } = await apiRequest('/payments');
    expect(payments.filter((p) => p.booking_id === id)).toHaveLength(1);
    await expect(send('POST', '/payments/checkout-session', { booking_id: id })).rejects.toThrow('This booking is already paid.');
  });

  it('turns the pending payment into the paid one instead of adding another', async () => {
    const booking = await book({ payment_method: 'pay_after_service' });
    const pendingId = booking.payment.id;
    await new Promise((resolve) => setTimeout(resolve, 5)); // ids come from the clock
    const { data } = await payOnline(booking.id);
    expect(data.payment).toMatchObject({ id: pendingId, status: 'succeeded' });
  });

  it('does not undo a payment when pay after service is chosen later', async () => {
    const { id } = await book();
    await payOnline(id);
    await payAfter(id);
    expect((await getBooking(id)).payment.status).toBe('succeeded');
  });
});

describe('cancelling a booking', () => {
  const cancelOnPage = async (id) => {
    await openPage(`/bookings/${id}`);
    await click('Cancel Booking');
  };

  it('refunds a paid booking and leaves it out of the totals', async () => {
    await cancelOnPage(PAID_BOOKING);
    expect(screen.getByText(/full refund of ₹4,248/i)).toBeInTheDocument();
    await click('Yes, Cancel Booking');
    expect(await screen.findByText('refunded (simulated)')).toBeInTheDocument();
    expect(await getBooking(PAID_BOOKING)).toMatchObject({ status: 'cancelled', payment: { status: 'refunded', amount: 4248 } });

    cleanup();
    await openPage('/dashboard');
    expect((await screen.findByText('Across 1 orders')).parentElement).toHaveTextContent('₹184');

    cleanup();
    await openPage('/payments');
    expect((await screen.findByText('Across 1 transaction')).parentElement).toHaveTextContent('₹184');
    expect(screen.getByText('refunded (simulated)')).toBeInTheDocument();
  });

  it('does not mention a refund for an unpaid booking', async () => {
    const { id } = await book({ payment_method: 'pay_after_service' });
    await cancelOnPage(id);
    expect(screen.getByText("You haven't been charged for this booking.")).toBeInTheDocument();
    expect(screen.queryByText(/refund/i)).not.toBeInTheDocument();
    await click('Yes, Cancel Booking');
    await screen.findByText('CANCELLED');
    expect(screen.queryByText(/refund/i)).not.toBeInTheDocument();
    expect((await getBooking(id)).payment.status).toBe('cancelled');
  });

  it('refunds paid bookings that an older version had already cancelled', async () => {
    const saved = JSON.parse(localStorage.getItem('serveease_mock_bookings')) ?? (await apiRequest('/bookings')).data;
    localStorage.setItem('serveease_mock_bookings', JSON.stringify(
      saved.map((b) => (b.id === PAID_BOOKING ? { ...b, status: 'cancelled' } : b))
    ));
    await restartApp();
    expect((await getBooking(PAID_BOOKING)).payment.status).toBe('refunded');
  });
});

describe('unpaid bookings', () => {
  it('show the amount due and no transaction id until paid', async () => {
    const { id } = await book({ payment_method: 'pay_after_service' });
    await openPage(`/bookings/${id}`);
    expect(await screen.findByText('Amount due')).toBeInTheDocument();
    expect(screen.queryByText(/paid$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^pay_/)).not.toBeInTheDocument();

    const { payment } = (await payOnline(id)).data;
    cleanup();
    await openPage(`/bookings/${id}`);
    expect(await screen.findByText(payment.provider_payment_id)).toBeInTheDocument();
    expect(screen.getByText('Total Paid')).toBeInTheDocument();
    expect(screen.queryByText('Amount due')).not.toBeInTheDocument();
  });

  it('are labelled by payment status in the bookings list', async () => {
    await book();
    const { id } = await book({ service_id: 'sofa-cleaning' });
    await setStatus(id, 'cancelled');
    await openPage('/bookings');
    expect(await screen.findAllByText('Total Paid')).toHaveLength(2);
    expect(screen.getAllByText(/^(Amount due|Not charged)$/)).toHaveLength(2);
  });

  it('show the amount due on the booking success page', async () => {
    const { id } = await book({ payment_method: 'pay_after_service' });
    await openPage(`/booking-success/${id}`);
    expect(await screen.findByText('Amount due')).toBeInTheDocument();
    expect(screen.getByText('PENDING')).toBeInTheDocument();
  });

  it('do not open the success page before they are confirmed', async () => {
    const { id } = await book();
    await openPage(`/booking-success/${id}`);
    expect(await screen.findByText(`Booking ${id}`)).toBeInTheDocument();
    expect(screen.queryByText(/you're all booked/i)).not.toBeInTheDocument();
  });
});

describe('booking success page', () => {
  it('shows an error with a retry when the booking fails to load', async () => {
    const { id } = await book({ payment_method: 'pay_after_service' });
    const { MockStore } = await import('../lib/mock/store');
    vi.spyOn(MockStore.prototype, 'getBooking').mockImplementationOnce(() => {
      throw new Error('Server is down');
    });

    await openPage(`/booking-success/${id}`);
    expect(await screen.findByText("We couldn't load this booking")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Bookings' })).toHaveAttribute('href', '/bookings');
    expect(screen.queryByText(/you're all booked/i)).not.toBeInTheDocument();

    await click('Try Again');
    expect(await screen.findByText(/you're all booked/i)).toBeInTheDocument();
  });
});

describe('checkout page', () => {
  it('shows the appointment in Indian time', async () => {
    const day = toDateKey(addDays(new Date(), 7));
    const scheduled_at = slotToISO(day, '02:00 PM - 04:00 PM');
    const { id } = await book({ scheduled_at });
    await openPage(`/checkout/${id}`);
    expect(await screen.findByText(new RegExp(`^${Number(day.slice(8))} \\w+ ${day.slice(0, 4)}, 0?2:00 pm$`, 'i'))).toBeInTheDocument();
    expect(screen.queryByText(scheduled_at)).not.toBeInTheDocument();
  });
});

describe('cart checkout', () => {
  it('promises payment after the job only when that option is selected', async () => {
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 },
    ]));
    await openPage('/checkout');
    await screen.findByText(/Flat 402/);
    expect(screen.getByText('Pay after the job by UPI or cash.')).toBeInTheDocument();
    expect(screen.getByText(PAYMENT_PROMISE)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /Online Payment/ }));
    expect(screen.queryByText('Pay after the job by UPI or cash.')).not.toBeInTheDocument();
    expect(screen.queryByText(PAYMENT_PROMISE)).not.toBeInTheDocument();
  });
});

describe('payment choices', () => {
  const openChoices = async (path) => {
    await openPage(path);
    const group = within(await screen.findByRole('group', { name: 'Payment method' }));
    return (name) => group.getByRole('radio', { name });
  };

  it('are a labelled group on the checkout page, and the chosen one is used', async () => {
    const { id } = await book();
    const choice = await openChoices(`/checkout/${id}`);
    expect(choice(/Card/)).toBeChecked();
    expect(choice(/Pay after the job/)).not.toBeChecked();

    fireEvent.click(choice(/Pay after the job/));
    expect(choice(/Pay after the job/)).toBeChecked();
    expect(choice(/Card/)).not.toBeChecked();
    await click('Confirm booking');
    await screen.findByText(/you're all booked/i);
    expect((await getBooking(id)).payment.status).toBe('pending');
  });

  it('are a labelled group in the cart checkout, and the chosen one is used', async () => {
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 },
    ]));
    const choice = await openChoices('/checkout');
    await screen.findByText(/Flat 402/);
    expect(choice(/Pay After Service/)).toBeChecked();
    expect(choice(/Online Payment/)).not.toBeChecked();

    fireEvent.click(choice(/Online Payment/));
    expect(choice(/Online Payment/)).toBeChecked();
    await click('Confirm booking');
    expect(await screen.findByText('Pay for your booking')).toBeInTheDocument();
  });
});

describe('bookings with nothing to pay yet', () => {
  it.each([
    ['checkout', '/checkout', 'Platform fee'],
    ['details', '/bookings', 'Platform fee'],
  ])('show a platform fee of 0 on the %s page', async (_name, path, label) => {
    const { id } = await book({ service_id: QUOTE_SERVICE });
    await openPage(`${path}/${id}`);
    expect((await screen.findByText(label)).parentElement).toHaveTextContent(/₹0$/);
  });

  it.each(['/payments/checkout-session', '/payments/confirm'])('are refused by %s', async (path) => {
    const { id } = await book({ service_id: QUOTE_SERVICE });
    await expect(send('POST', path, { booking_id: id })).rejects.toMatchObject({
      status: 409,
      message: 'There is nothing to pay online for this booking.',
    });
    expect(await getBooking(id)).toMatchObject({ status: 'pending', payment: { status: 'pending' } });

    await payAfter(id);
    expect(await getBooking(id)).toMatchObject({ status: 'confirmed', payment: { status: 'pending' } });
  });

  it('have a heading about confirming, not paying', async () => {
    const { id } = await book({ service_id: QUOTE_SERVICE });
    await openPage(`/checkout/${id}`);
    expect(await screen.findByRole('heading', { name: 'Confirm your booking' })).toBeInTheDocument();
    expect(screen.queryByText('Pay for your booking')).not.toBeInTheDocument();
  });

  it('can only be confirmed with pay after service on the checkout page', async () => {
    const { id } = await book({ service_id: QUOTE_SERVICE });
    await openPage(`/checkout/${id}`);
    expect(await screen.findByText('Pay after the job')).toBeInTheDocument();
    expect(screen.queryByText('Pay online (demo)')).not.toBeInTheDocument();
    expect(screen.queryByText('Credit / Debit Card / UPI')).not.toBeInTheDocument();

    await click('Confirm booking');
    await screen.findByText(/you're all booked/i);
    expect(await getBooking(id)).toMatchObject({ status: 'confirmed', payment: { status: 'pending', provider: 'pay_after_service' } });
  });

  it('can only be confirmed with pay after service in the cart checkout', async () => {
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: QUOTE_SERVICE, name: 'Pigeon net installation', bhk: null, quantity: 1, price: 0 },
    ]));
    await openPage('/checkout');
    await screen.findByText(/Flat 402/);
    expect(screen.getByText('Pay After Service')).toBeInTheDocument();
    expect(screen.queryByText('Online Payment / UPI')).not.toBeInTheDocument();

    await click('Confirm booking');
    await screen.findByText(/you're all booked/i);
    const { data: [booking] } = await apiRequest('/bookings');
    expect(booking).toMatchObject({ total_amount: 0, status: 'confirmed', payment: { status: 'pending', provider: 'pay_after_service' } });
  });

  it('say "Confirm booking" instead of "Pay now" on the details page', async () => {
    const { id } = await book({ service_id: QUOTE_SERVICE });
    await openPage(`/bookings/${id}`);
    fireEvent.click(await screen.findByRole('link', { name: 'Confirm booking' }));
    expect(await screen.findByText('Pay after the job')).toBeInTheDocument();
  });
});

describe('pay now link', () => {
  it('leads from the booking details back to checkout', async () => {
    const { id } = await book();
    await openPage(`/bookings/${id}`);
    fireEvent.click(await screen.findByRole('link', { name: 'Pay now' }));
    expect(await screen.findByText('Pay for your booking')).toBeInTheDocument();
  });

  it.each([
    ['pay after service', (id) => payAfter(id)],
    ['paid', (id) => payOnline(id)],
    ['cancelled', (id) => setStatus(id, 'cancelled')],
  ])('is hidden when the booking is %s', async (_name, change) => {
    const { id } = await book();
    await change(id);
    await openPage(`/bookings/${id}`);
    await screen.findByText(`Booking ${id}`);
    expect(screen.queryByRole('link', { name: 'Pay now' })).not.toBeInTheDocument();
  });
});

describe('booked size and quantity', () => {
  it.each([
    [{ service_id: 'full-home-cleaning', bhk: '3BHK' }, '3BHK'],
    [{ service_id: 'sofa-cleaning', quantity: 5 }, '5 seats'],
    [{ service_id: 'carpet-cleaning', quantity: 40 }, '40 sq ft'],
    [{
      cart_items: [
        { serviceId: 'full-home-cleaning', name: 'Full home cleaning', bhk: 3, quantity: 1 },
        { serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1 },
        { serviceId: 'sofa-cleaning', name: 'Sofa cleaning', bhk: null, quantity: 4 },
      ],
      service_id: 'full-home-cleaning',
    }, 'Full home cleaning: 3BHK, Sofa cleaning: 4 seats'],
  ])('are shown on the checkout and details pages: %o', async (fields, expected) => {
    const { id } = await book(fields);
    await openPage(`/checkout/${id}`);
    expect(await screen.findByText(expected)).toBeInTheDocument();
    cleanup();
    await openPage(`/bookings/${id}`);
    expect(await screen.findByText(expected)).toBeInTheDocument();
  });
});
