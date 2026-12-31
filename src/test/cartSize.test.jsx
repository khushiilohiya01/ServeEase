import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { MemoryRouter } from 'react-router-dom';
import { SERVICES, getServiceNumericPrice } from '../data/servicesData';
import { slotInDays } from './slotInDays';

const findService = (id) => SERVICES.find((s) => s.id === id);

// a cart item the way older versions of the app saved it
const savedItem = (serviceId, bhk, price) => {
  const { name, category, description, pricing } = findService(serviceId);
  return { cartItemId: `${serviceId}-1`, serviceId, name, category, description, pricing, isBhkEligible: true, bhk, quantity: 1, price };
};

let apiRequest;

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
});

afterEach(cleanup);

async function openCart(items) {
  localStorage.setItem('serveease_guest_cart', JSON.stringify(items));
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { CartPage } = await import('../features/cart/CartPage');
  render(
    <MemoryRouter>
      <AuthProvider>
        <CartProvider>
          <CartPage />
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
  await screen.findByText(/your service cart/i);
}

const savedCart = () => JSON.parse(localStorage.getItem('serveease_guest_cart'));
const sizeButtons = () => screen.getAllByRole('button', { name: /BHK/ }).map((b) => b.textContent);

async function bookCart() {
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
  const { data } = await apiRequest('/bookings', {
    method: 'POST',
    body: JSON.stringify({
      address_id: 1, scheduled_at: slotInDays(7), cart_items: savedCart(), subtotal: 1, total_amount: 1,
    }),
  });
  return data;
}

describe('cart flat size', () => {
  it('charges 4999 before tax and fee for full home cleaning at 3BHK', async () => {
    await openCart([savedItem('full-home-cleaning', '2BHK', 3999)]);
    fireEvent.click(screen.getByRole('button', { name: /3 ?BHK/ }));

    expect(savedCart()[0]).toMatchObject({ bhk: '3BHK', price: 4999 });
    expect(await bookCart()).toMatchObject({ subtotal: 4999, tax_amount: 250, platform_fee: 49, total_amount: 5298 });
  });

  it('shows only the sizes that have a price', async () => {
    await openCart([savedItem('full-home-cleaning', '2BHK', 3999)]);
    expect(sizeButtons()).toEqual(['1BHK', '2BHK', '3BHK', '4BHK+']);
    cleanup();
    await openCart([savedItem('move-in-cleaning', '2BHK', 4499)]);
    expect(sizeButtons()).toEqual(['1BHK', '2BHK', '3BHK']);
  });

  it('repairs carts saved with a number as the size', async () => {
    await openCart([savedItem('full-home-cleaning', 3, 3999)]);
    expect(savedCart()[0]).toMatchObject({ bhk: '3BHK', price: 4999 });
    expect((await bookCart()).subtotal).toBe(4999);
  });

  it('cannot be changed to a size already in the cart for the same service', async () => {
    const showError = vi.spyOn(toast, 'error');
    await openCart([
      { ...savedItem('full-home-cleaning', '2BHK', 3999), cartItemId: 'c1' },
      { ...savedItem('full-home-cleaning', '3BHK', 4999), cartItemId: 'c2' },
      savedItem('move-in-cleaning', '2BHK', 4499),
    ]);
    const before = savedCart();
    const [firstItem3Bhk] = screen.getAllByRole('button', { name: '3BHK' });
    fireEvent.click(firstItem3Bhk);
    expect(savedCart()).toEqual(before);
    expect(showError).toHaveBeenCalledWith("'Full home cleaning' for 3BHK is already in your cart");

    // a size nobody else has is still fine, even if another service uses it
    fireEvent.click(screen.getAllByRole('button', { name: '1BHK' })[0]);
    expect(savedCart().map((i) => i.bhk)).toEqual(['1BHK', '3BHK', '2BHK']);
  });
});

describe('size lookup', () => {
  const full = findService('full-home-cleaning');

  it.each([[3, 4999], ['3', 4999], ['3BHK', 4999], [4, 5999], ['4BHK+', 5999]])('prices size %s at %i', (size, price) => {
    expect(getServiceNumericPrice(full, size)).toBe(price);
  });

  it.each([[0], [33], ['abc'], [null], ['toString'], [{}]])('uses the 2BHK price for the invalid size %s', (size) => {
    expect(getServiceNumericPrice(full, size)).toBe(3999);
  });

  it('uses the 2BHK price when a service has no 4BHK+ price', () => {
    expect(getServiceNumericPrice(findService('move-in-cleaning'), 4)).toBe(4499);
  });
});
