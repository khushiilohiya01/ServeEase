import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { MemoryRouter } from 'react-router-dom';

let apiRequest;

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saveAddress = () => fireEvent.click(screen.getByRole('button', { name: /save address/i }));

// logs in as Alex, who has no saved addresses, so the form opens straight away
beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem(
    'serveease_guest_cart',
    JSON.stringify([{ cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 }])
  );
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  const { CartProvider } = await import('../context/CartContext');
  const { CartCheckoutPage } = await import('../features/checkout/CartCheckoutPage');
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'alex.rivera@example.com', password: 'demo1234' }),
  });
  render(
    <MemoryRouter>
      <CartProvider>
        <CartCheckoutPage />
      </CartProvider>
    </MemoryRouter>
  );
  await screen.findByLabelText(/street address/i);
});

afterEach(cleanup);

describe('cart checkout address form', () => {
  it('saves the state the user enters', async () => {
    type(/street address/i, '12 Hill Road');
    type(/city/i, 'Mumbai');
    type(/state/i, 'Maharashtra');
    type(/pincode/i, '400050');
    saveAddress();

    await waitFor(async () => {
      const { data } = await apiRequest('/addresses');
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({ city: 'Mumbai', state: 'Maharashtra', postal_code: '400050' });
    });
  });

  it('does not save an incomplete address and names what is missing', async () => {
    const showError = vi.spyOn(toast, 'error');
    type(/state/i, 'Maharashtra');
    type(/pincode/i, '56003');
    saveAddress();

    expect(showError).toHaveBeenCalledWith('Please enter: street address, city, 6-digit PIN code');
    const { data } = await apiRequest('/addresses');
    expect(data).toEqual([]);
  });
});
