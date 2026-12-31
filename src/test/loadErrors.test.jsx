import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { slotInDays } from './slotInDays';

let apiRequest;
let MockStore;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = async (name, role = 'button') => fireEvent.click(await screen.findByRole(role, { name }));

// the next call to a store method fails, as if the server was down
const failOnce = (method) =>
  vi.spyOn(MockStore.prototype, method).mockImplementationOnce(() => {
    throw new Error('Server is down');
  });

async function openPage(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { BookingDetailPage } = await import('../features/bookings/BookingDetailPage');
  const { BookingWizardPage } = await import('../features/booking/BookingWizardPage');
  const { BookingsListPage } = await import('../features/bookings/BookingsListPage');
  const { BookingSuccessPage } = await import('../features/checkout/BookingSuccessPage');
  const { CartCheckoutPage } = await import('../features/checkout/CartCheckoutPage');
  const { CheckoutPage } = await import('../features/checkout/CheckoutPage');
  const { DashboardPage } = await import('../features/dashboard/DashboardPage');
  const { PaymentsPage } = await import('../features/payments/PaymentsPage');
  const { ProfilePage } = await import('../features/profile/ProfilePage');
  const { ServiceDetailPage } = await import('../features/services/ServiceDetailPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/bookings" element={<BookingsListPage />} />
            <Route path="/bookings/:bookingId" element={<BookingDetailPage />} />
            <Route path="/booking-success/:bookingId" element={<BookingSuccessPage />} />
            <Route path="/booking/:serviceId" element={<BookingWizardPage />} />
            <Route path="/checkout" element={<CartCheckoutPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/checkout/:bookingId" element={<CheckoutPage />} />
            <Route path="/services/:serviceId" element={<ServiceDetailPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/payments" element={<PaymentsPage />} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

// logs in as Rahul, who has two bookings, two payments and two saved addresses
beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  ({ MockStore } = await import('../lib/mock/store'));
  await send('POST', '/auth/login', { email: 'rahul.sharma@example.com', password: 'demopassword' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('bookings list', () => {
  it('shows an error instead of an empty list, and loads again on retry', async () => {
    failOnce('listBookings');
    await openPage('/bookings');
    expect(await screen.findByText("We couldn't load your bookings")).toBeInTheDocument();
    expect(screen.queryByText("You haven't booked anything yet")).not.toBeInTheDocument();

    await click('Try Again');
    expect(await screen.findByText('#SE-26K701')).toBeInTheDocument();
  });

  it('keeps the filters when one of them fails to load', async () => {
    await openPage('/bookings');
    failOnce('listBookings');
    await click('Completed');
    expect(await screen.findByText("We couldn't load your bookings")).toBeInTheDocument();
    expect(screen.queryByText('#SE-26K701')).not.toBeInTheDocument();

    await click('All Bookings');
    expect(await screen.findByText('#SE-26K701')).toBeInTheDocument();
  });
});

describe('a bookings list with nothing in it', () => {
  it('says which filter is empty and leads back to all bookings', async () => {
    await openPage('/bookings');
    await click('Cancelled');
    expect(await screen.findByText('No cancelled bookings')).toBeInTheDocument();
    expect(screen.queryByText("You haven't booked anything yet")).not.toBeInTheDocument();

    await click('Show all bookings');
    expect(await screen.findByText('#SE-26K701')).toBeInTheDocument();
  });

  it('invites a customer with no bookings to book', async () => {
    await send('POST', '/auth/login', { email: 'alex.rivera@example.com', password: 'demo1234' });
    await openPage('/bookings');
    expect(await screen.findByText("You haven't booked anything yet")).toBeInTheDocument();
    expect(screen.queryByText('Show all bookings')).not.toBeInTheDocument();
  });
});

describe('dashboard', () => {
  it.each(['listBookings', 'listPayments'])('shows an error instead of zeros when %s fails', async (method) => {
    failOnce(method);
    await openPage('/dashboard');
    expect(await screen.findByText("We couldn't load your dashboard")).toBeInTheDocument();
    expect(screen.queryByText('Total Spent')).not.toBeInTheDocument();
    expect(screen.queryByText('No service appointments scheduled yet.')).not.toBeInTheDocument();

    await click('Try Again');
    expect((await screen.findByText('Across 2 orders')).parentElement).toHaveTextContent('₹4,432');
  });
});

describe('payments', () => {
  it('shows an error instead of an empty history, and loads again on retry', async () => {
    failOnce('listPayments');
    await openPage('/payments');
    expect(await screen.findByText("We couldn't load your payments")).toBeInTheDocument();
    expect(screen.queryByText('No payment records found')).not.toBeInTheDocument();

    await click('Try Again');
    expect(await screen.findByText('Across 2 transactions')).toBeInTheDocument();
  });
});

describe('a page for one booking or service', () => {
  const newBooking = async () => {
    const { data } = await send('POST', '/bookings', {
      service_id: 'tap-leaking', address_id: 1, scheduled_at: slotInDays(7),
    });
    return data.id;
  };

  it.each([
    ['booking details', 'getBooking', async () => `/bookings/${await newBooking()}`, 'this booking', 'Back to all bookings'],
    ['checkout', 'getBooking', async () => `/checkout/${await newBooking()}`, 'this booking', 'Pay for your booking'],
    ['service details', 'getService', async () => '/services/tap-leaking', 'this service', 'Select Slot & Book'],
  ])('offers a retry when %s fail to load', async (_name, method, getPath, thing, loadedText) => {
    const path = await getPath();
    failOnce(method);
    await openPage(path);
    expect(await screen.findByText(`We couldn't load ${thing}`)).toBeInTheDocument();
    expect(screen.queryByText(/not found|not available/i)).not.toBeInTheDocument();

    await click('Try Again');
    expect(await screen.findByText(loadedText)).toBeInTheDocument();
  });

  it.each([
    ['/bookings/SE-NONE', 'Booking details not available.'],
    ['/checkout/SE-NONE', 'Booking not found.'],
    ['/services/no-such-service', 'Service not found'],
  ])('says %s does not exist, without a retry', async (path, message) => {
    await openPage(path);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
  });

  it('skips checkout when the booking is already paid', async () => {
    await openPage('/checkout/SE-26K701');
    expect(await screen.findByText(/you're all booked/i)).toBeInTheDocument();
  });
});

describe('saved addresses that fail to load', () => {
  const ERROR = "We couldn't load your addresses";

  it('leave the profile form working, and load again on retry', async () => {
    failOnce('listAddresses');
    await openPage('/profile');
    expect(await screen.findByText(ERROR)).toBeInTheDocument();
    expect(screen.queryByText('No saved addresses in your account yet.')).not.toBeInTheDocument();

    type(/full name/i, 'Rahul S');
    await click(/save profile changes/i);
    await vi.waitFor(async () => expect((await apiRequest('/auth/me')).data.full_name).toBe('Rahul S'));

    await click('Try Again');
    expect(await screen.findByText(/Tower B/)).toBeInTheDocument();
  });

  it('do not stop a cart booking to a new address', async () => {
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 },
    ]));
    failOnce('listAddresses');
    await openPage('/checkout');
    expect(await screen.findByText(ERROR)).toBeInTheDocument();

    await click('Add New');
    type(/street address/i, '12 Hill Road');
    type(/city/i, 'Mumbai');
    type(/state/i, 'Maharashtra');
    type(/pincode/i, '400050');
    await click('Save Address');

    // the new address and the error are both on screen
    expect(await screen.findByRole('radio', { name: /12 Hill Road/ })).toBeChecked();
    expect(screen.getByText(ERROR)).toBeInTheDocument();

    // a retry brings the others back and keeps the choice
    await click('Try Again');
    expect(await screen.findByRole('radio', { name: /Tower B/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /12 Hill Road/ })).toBeChecked();
    expect(screen.queryByText(ERROR)).not.toBeInTheDocument();

    await click('Confirm booking');
    await screen.findByText(/you're all booked/i);
    const { data: [booking] } = await apiRequest('/bookings');
    expect(booking.address_snapshot).toMatchObject({ line1: '12 Hill Road', city: 'Mumbai' });
  });

  it('open the cart address form if a retry finds there are none', async () => {
    await send('POST', '/auth/login', { email: 'alex.rivera@example.com', password: 'demo1234' });
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 },
    ]));
    failOnce('listAddresses');
    await openPage('/checkout');
    await click('Add New');
    await click('Cancel');
    expect(screen.queryByLabelText(/street address/i)).not.toBeInTheDocument();

    await click('Try Again');
    expect(await screen.findByLabelText(/street address/i)).toBeInTheDocument();
  });
});

describe('booking form', () => {
  it('can still book a new address when the saved ones fail to load', async () => {
    failOnce('listAddresses');
    await openPage('/booking/tap-leaking');
    await click('Continue to Address');
    expect(await screen.findByText("We couldn't load your addresses")).toBeInTheDocument();

    await click('New Address');
    type(/street line 1/i, '12 Hill Road');
    type(/city/i, 'Mumbai');
    type(/state/i, 'Maharashtra');
    type(/pin code/i, '400050');
    await click('Review Booking');
    await click('Proceed to Checkout');
    await screen.findByText('Pay for your booking');
    const { data: [booking] } = await apiRequest('/bookings');
    expect(booking.address_snapshot).toMatchObject({ line1: '12 Hill Road', city: 'Mumbai' });
  });

  it('brings the saved addresses back on retry, with the default selected', async () => {
    failOnce('listAddresses');
    await openPage('/booking/tap-leaking');
    await click('Continue to Address');
    await click('Try Again');
    expect(await screen.findByText(/Tower B/)).toBeInTheDocument();
    await click('Review Booking');
    expect(await screen.findByText(/Home: Flat 402/)).toBeInTheDocument();
  });

  it('offers a retry when the service fails to load', async () => {
    failOnce('getService');
    await openPage('/booking/tap-leaking');
    expect(await screen.findByText("We couldn't load this service")).toBeInTheDocument();
    expect(screen.queryByText('Service not found.')).not.toBeInTheDocument();
    await click('Try Again');
    expect(await screen.findByText('Step 1: Pick a date and time')).toBeInTheDocument();
  });

  it('leads back to the services when the service does not exist', async () => {
    await openPage('/booking/no-such-service');
    expect(await screen.findByText('Service not found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explore Services' })).toHaveAttribute('href', '/services');
    expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
  });
});
