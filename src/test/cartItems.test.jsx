import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SERVICES, getServiceNumericPrice } from '../data/servicesData';

function saveCart(...choices) {
  localStorage.setItem('serveease_guest_cart', JSON.stringify(choices.map(({ id, bhk = null, quantity = 1 }) => {
    const service = SERVICES.find((s) => s.id === id);
    return {
      cartItemId: `${id}-${bhk}`, serviceId: id, name: service.name, pricing: service.pricing,
      isBhkEligible: bhk !== null, bhk, quantity, price: getServiceNumericPrice(service, bhk, quantity),
    };
  })));
}

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  const { apiRequest } = await import('../lib/apiClient');
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
});

afterEach(cleanup);

async function openPage(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { CartPage } = await import('../features/cart/CartPage');
  const { CartCheckoutPage } = await import('../features/checkout/CartCheckoutPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CartCheckoutPage />} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe.each([['cart', '/cart'], ['cart checkout', '/checkout']])('the %s', (_name, path) => {
  it('shows the chosen quantity, and the flat size only once', async () => {
    saveCart(
      { id: 'sofa-cleaning', quantity: 5 },
      { id: 'carpet-cleaning', quantity: 40 },
      { id: 'full-home-cleaning', bhk: '3BHK' },
    );
    await openPage(path);
    expect(await screen.findByText('5 seats')).toBeInTheDocument();
    expect(screen.getByText('40 sq ft')).toBeInTheDocument();
    expect(screen.getAllByText(/3BHK/)).toHaveLength(1);
  });
});
