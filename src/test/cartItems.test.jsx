import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SERVICES, getServiceNumericPrice } from '../data/servicesData';

const savedCart = () => JSON.parse(localStorage.getItem('serveease_guest_cart'));
const click = async (name) => fireEvent.click(await screen.findByRole('button', { name }));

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
  const { ServiceDetailPage } = await import('../features/services/ServiceDetailPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CartCheckoutPage />} />
            <Route path="/services/:serviceId" element={<ServiceDetailPage />} />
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

describe('the cart button on a service page', () => {
  const IN_CART = { name: 'In cart, view cart' };

  it('adds the service once, then leads to the cart', async () => {
    await openPage('/services/tap-leaking');
    await click('Add to Cart');
    expect(savedCart()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /cart/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', IN_CART));
    expect(await screen.findByText('Your Service Cart (1)')).toBeInTheDocument();
  });

  it('updates the quantity and price of the item already in the cart', async () => {
    saveCart({ id: 'tap-leaking' }, { id: 'sofa-cleaning', quantity: 3 });
    await openPage('/services/sofa-cleaning');
    expect(await screen.findByRole('link', IN_CART)).toHaveAttribute('href', '/cart');

    await click('Increase quantity');
    expect(screen.queryByRole('link', IN_CART)).not.toBeInTheDocument();
    await click('Update cart');
    expect(savedCart()).toMatchObject([
      { serviceId: 'tap-leaking', quantity: 1, price: 129 },
      { cartItemId: 'sofa-cleaning-null', quantity: 4, price: 996 },
    ]);
    expect(screen.getByRole('link', IN_CART)).toBeInTheDocument();
  });

  it('keeps the minimum charge when a quantity is updated', async () => {
    saveCart({ id: 'carpet-cleaning', quantity: 20 });
    await openPage('/services/carpet-cleaning');
    await click('Decrease quantity');
    await click('Update cart');
    expect(savedCart()).toMatchObject([{ quantity: 19, price: 599 }]);
  });

  it('opens with the quantity in the cart, which can still be changed', async () => {
    saveCart({ id: 'sofa-cleaning', quantity: 5 });
    await openPage('/services/sofa-cleaning');
    expect(await screen.findByText('5 seats')).toBeInTheDocument();
    expect(screen.getByText('₹1,245')).toBeInTheDocument();
    expect(screen.getByRole('link', IN_CART)).toBeInTheDocument();

    await click('Decrease quantity');
    expect(screen.getByText('4 seats')).toBeInTheDocument();
    await click('Update cart');
    expect(savedCart()).toMatchObject([{ quantity: 4, price: 996 }]);
  });

  it('keeps keyboard focus when it turns into a link', async () => {
    await openPage('/services/sofa-cleaning');
    (await screen.findByRole('button', { name: 'Add to Cart' })).focus();
    await click('Add to Cart');
    expect(screen.getByRole('link', IN_CART)).toHaveFocus();

    await click('Increase quantity');
    screen.getByRole('button', { name: 'Update cart' }).focus();
    await click('Update cart');
    expect(screen.getByRole('link', IN_CART)).toHaveFocus();
  });

  it('adds another flat size as its own item', async () => {
    saveCart({ id: 'full-home-cleaning', bhk: '2BHK' });
    await openPage('/services/full-home-cleaning');
    expect(await screen.findByRole('link', IN_CART)).toBeInTheDocument();
    await click('3BHK');
    await click('Add to Cart');
    expect(savedCart()).toMatchObject([{ bhk: '2BHK', price: 3999 }, { bhk: '3BHK', price: 4999 }]);
  });
});
