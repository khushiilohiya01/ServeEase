import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

let apiRequest;
let MockStore;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const click = async (name, role = 'button') => fireEvent.click(await screen.findByRole(role, { name }));

// the next call to a store method fails, as if the server was down
const failOnce = (method) =>
  vi.spyOn(MockStore.prototype, method).mockImplementationOnce(() => {
    throw new Error('Server is down');
  });

async function openPage(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { BookingsListPage } = await import('../features/bookings/BookingsListPage');
  const { DashboardPage } = await import('../features/dashboard/DashboardPage');
  const { PaymentsPage } = await import('../features/payments/PaymentsPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/bookings" element={<BookingsListPage />} />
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
