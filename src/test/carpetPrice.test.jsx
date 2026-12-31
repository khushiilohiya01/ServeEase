import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SERVICES, formatPricingDisplay, getServiceNumericPrice } from '../data/servicesData';
import { slotInDays } from './slotInDays';

const findService = (id) => SERVICES.find((s) => s.id === id);
const carpet = findService('carpet-cleaning');
const price = (id, quantity) => getServiceNumericPrice(findService(id), undefined, quantity);

let apiRequest;

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
});

afterEach(cleanup);

async function renderPage(path, route, load) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const Page = await load();
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path={route} element={<Page />} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

const savedCart = () => JSON.parse(localStorage.getItem('serveease_guest_cart'));

describe('carpet cleaning price', () => {
  it.each([[10, 599], [19, 599], [20, 600], [50, 1500]])('charges for %i sq ft: ₹%i', (area, expected) => {
    expect(price('carpet-cleaning', area)).toBe(expected);
  });

  it('starts at 20 sq ft and goes to the cart at that price', async () => {
    await renderPage('/services/carpet-cleaning', '/services/:serviceId',
      async () => (await import('../features/services/ServiceDetailPage')).ServiceDetailPage);
    expect(await screen.findByText(/^20 sq ft/)).toBeInTheDocument();
    expect(screen.getByText('₹600')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /decrease quantity/i }));
    expect(screen.getByText('₹599')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add to cart/i }));
    expect(savedCart()[0]).toMatchObject({ quantity: 19, price: 599 });
  });

  it('is booked at the same price the cart shows', async () => {
    await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
    });
    const { data } = await apiRequest('/bookings', {
      method: 'POST',
      body: JSON.stringify({
        address_id: 1,
        scheduled_at: slotInDays(7),
        cart_items: [{ serviceId: 'carpet-cleaning', quantity: 50, price: 1 }],
      }),
    });
    expect(data.subtotal).toBe(1500);
  });

  it('repairs a saved cart that started at 599 sq ft', async () => {
    const pricing = { kind: 'per_unit', unitLabel: 'sq ft', price: 30, min: 599 };
    localStorage.setItem('serveease_guest_cart', JSON.stringify([
      { cartItemId: 'c1', serviceId: 'carpet-cleaning', name: carpet.name, category: 'cleaning', pricing, bhk: null, quantity: 599, price: 17970 },
    ]));
    await renderPage('/cart', '/cart', async () => (await import('../features/cart/CartPage')).CartPage);
    await screen.findByText(/your service cart/i);
    expect(savedCart()[0]).toMatchObject({ quantity: 20, price: 600 });
  });

  it('describes the minimum as a charge', () => {
    expect(formatPricingDisplay(carpet.pricing)).toBe('₹30 per sq ft (min ₹599)');
  });
});

describe('services with a minimum quantity', () => {
  it.each([[undefined, 747], [1, 747], [3, 747], [5, 1245]])('charges a sofa with %s seats: ₹%i', (seats, expected) => {
    expect(price('sofa-cleaning', seats)).toBe(expected);
  });

  it('still describes the sofa minimum as seats', () => {
    expect(formatPricingDisplay(findService('sofa-cleaning').pricing)).toBe('₹249 per seat (min 3)');
  });

  it.each([['abc'], [-2], [2.5], [0], [Infinity], [null]])('uses the starting quantity for %s', (quantity) => {
    expect(price('sofa-cleaning', quantity)).toBe(747);
    expect(price('bathroom-cleaning', quantity)).toBe(449);
    expect(price('carpet-cleaning', quantity)).toBe(600);
  });
});
