import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

let apiRequest;

const click = async (name) => fireEvent.click(await screen.findByRole('button', { name }));

// logs in as Rahul, whose default address is Home and who also has an Office
beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('serveease_guest_cart', JSON.stringify([
    { cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 },
  ]));
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
});

afterEach(cleanup);

async function openPage(path) {
  const { CartProvider } = await import('../context/CartContext');
  const { BookingWizardPage } = await import('../features/booking/BookingWizardPage');
  const { CartCheckoutPage } = await import('../features/checkout/CartCheckoutPage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <CartProvider>
        <Routes>
          <Route path="/booking/:serviceId" element={<BookingWizardPage />} />
          <Route path="/checkout" element={<CartCheckoutPage />} />
          <Route path="*" element={<p>Booked</p>} />
        </Routes>
      </CartProvider>
    </MemoryRouter>
  );
}

it.each([
  ['booking form', '/booking/tap-leaking', ['Continue to Address'], ['Review Booking', 'Proceed to Checkout']],
  ['cart checkout', '/checkout', [], ['Confirm booking']],
])('saved addresses in the %s are a labelled group, and the chosen one is booked', async (_name, path, before, after) => {
  await openPage(path);
  for (const name of before) await click(name);
  const group = within(await screen.findByRole('group', { name: 'Saved Addresses' }));
  expect(group.getByRole('radio', { name: /Home/ })).toBeChecked();

  fireEvent.click(group.getByRole('radio', { name: /Office/ }));
  expect(group.getByRole('radio', { name: /Office/ })).toBeChecked();
  expect(group.getByRole('radio', { name: /Home/ })).not.toBeChecked();

  for (const name of after) await click(name);
  await screen.findByText('Booked');
  expect((await apiRequest('/bookings')).data[0].address_id).toBe(2);
});
