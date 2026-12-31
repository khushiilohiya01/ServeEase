import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { SERVICES } from '../data/servicesData';
import { slotInDays } from './slotInDays';

const findService = (id) => SERVICES.find((s) => s.id === id);

let apiRequest;

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
});

afterEach(cleanup);

const login = () =>
  apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });

function CurrentPath() {
  const location = useLocation();
  return <div data-testid="path">{location.pathname + location.search}</div>;
}

// the browser's own back button
function BrowserBack() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Browser back</button>;
}

async function openApp(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { ProtectedRoute } = await import('../components/layout/ProtectedRoute');
  const { LoginPage } = await import('../features/auth/LoginPage');
  const { ServiceCard } = await import('../components/services/ServiceCard');
  const { ServiceDetailPage } = await import('../features/services/ServiceDetailPage');
  const { BookingWizardPage } = await import('../features/booking/BookingWizardPage');
  const { CheckoutPage } = await import('../features/checkout/CheckoutPage');
  const { BookingDetailPage } = await import('../features/bookings/BookingDetailPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <CurrentPath />
          <BrowserBack />
          <Routes>
            <Route path="/card" element={<ServiceCard service={findService('full-home-cleaning')} />} />
            <Route path="/services/:serviceId" element={<ServiceDetailPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route path="/booking/:serviceId" element={<BookingWizardPage />} />
              <Route path="/checkout/:bookingId" element={<CheckoutPage />} />
              <Route path="/bookings/:bookingId" element={<BookingDetailPage />} />
            </Route>
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

const clickButton = async (name) => fireEvent.click(await screen.findByRole('button', { name }));

async function reviewAndBook(shownPrice) {
  await clickButton(/continue to address/i);
  await clickButton(/review booking/i);
  await screen.findByText(/check and confirm/i);
  expect(screen.getAllByText(shownPrice).length).toBeGreaterThan(0);
  await clickButton(/proceed to checkout/i);
  await screen.findByText(/pay for your booking/i);
  expect(screen.getByText(shownPrice)).toBeInTheDocument();
  return (await apiRequest('/bookings')).data[0];
}

describe('booking straight from a service', () => {
  it('keeps 3BHK through login, a refresh and the final booking', async () => {
    await openApp('/services/full-home-cleaning');
    await clickButton('3BHK');
    expect(screen.getByText('₹4,999')).toBeInTheDocument();
    await clickButton(/select slot & book/i);

    fireEvent.change(await screen.findByLabelText(/email/i), { target: { value: 'rahul.sharma@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'demopassword' } });
    fireEvent.submit(screen.getByLabelText(/email/i).closest('form'));
    await screen.findByRole('button', { name: /continue to address/i });

    const pathBeforeRefresh = screen.getByTestId('path').textContent;
    cleanup();
    await openApp(pathBeforeRefresh);

    const booking = await reviewAndBook('₹4,999');
    expect(booking).toMatchObject({ bhk: '3BHK', quantity: 1, subtotal: 4999, total_amount: 5298 });

    // going back from checkout opens that booking, which keeps the size too
    fireEvent.click(screen.getByRole('link', { name: 'Back to your booking' }));
    expect(await screen.findByText('3BHK')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(`/bookings/${booking.id}`);
    expect(screen.getAllByText('₹4,999').length).toBeGreaterThan(0);
  });

  it('does not go back to the booking form once the booking is made', async () => {
    await login();
    await openApp('/services/tap-leaking');
    await clickButton(/select slot & book/i);
    await reviewAndBook('₹129');
    await clickButton('Browser back');
    expect(await screen.findByRole('button', { name: /select slot & book/i })).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/services/tap-leaking');
    expect((await apiRequest('/bookings')).data).toHaveLength(3);
  });

  it('keeps the chosen number of sofa seats', async () => {
    await login();
    await openApp('/services/sofa-cleaning');
    await clickButton(/increase quantity/i);
    await clickButton(/increase quantity/i);
    expect(screen.getByText('₹1,245')).toBeInTheDocument();
    await clickButton(/select slot & book/i);

    expect(await screen.findByText('5 seats')).toBeInTheDocument();
    expect(await reviewAndBook('₹1,245')).toMatchObject({ quantity: 5, subtotal: 1245 });
  });

  it('books the size shown on the service card', async () => {
    await login();
    await openApp('/card');
    await clickButton('4BHK+');
    expect(screen.getByText('₹5,999')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Book' }));
    expect(await reviewAndBook('₹5,999')).toMatchObject({ bhk: '4BHK+', subtotal: 5999 });
  });
});

describe('size and quantity in the booking URL', () => {
  it.each([
    ['/booking/full-home-cleaning?size=4BHK+', '₹5,999'],
    ['/booking/full-home-cleaning?size=99BHK', '₹3,999'],
    ['/booking/full-home-cleaning?size=%3Cb%3E', '₹3,999'],
    ['/booking/full-home-cleaning', '₹3,999'],
    ['/booking/sofa-cleaning?quantity=abc', '₹747'],
    ['/booking/sofa-cleaning?quantity=-5', '₹747'],
    ['/booking/sofa-cleaning?quantity=1', '₹747'],
    ['/booking/carpet-cleaning?quantity=2.5', '₹600'],
    ['/booking/tap-leaking?size=3BHK&quantity=9', '₹129'],
  ])('%s is priced at %s and booked at the same price', async (path, shownPrice) => {
    await login();
    await openApp(path);
    const booking = await reviewAndBook(shownPrice);
    expect(`₹${booking.subtotal.toLocaleString('en-IN')}`).toBe(shownPrice);
  });
});

describe('mock store price', () => {
  it('works out the price itself and ignores totals sent by the page', async () => {
    await login();
    const { data } = await apiRequest('/bookings', {
      method: 'POST',
      body: JSON.stringify({
        service_id: 'full-home-cleaning', address_id: 1, bhk: '3BHK', quantity: 50, price: 1, subtotal: 1, total_amount: 1,
        scheduled_at: slotInDays(7),
      }),
    });
    expect(data).toMatchObject({ bhk: '3BHK', quantity: 1, subtotal: 4999, total_amount: 5298 });
  });
});
