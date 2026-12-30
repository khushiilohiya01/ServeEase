import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const CART = [{ cartItemId: 'c1', serviceId: 'tap-leaking', name: 'Tap leaking', bhk: null, quantity: 1, price: 129 }];

let apiRequest;

// Alex has no saved addresses, so the wizard and cart open the new address form by themselves
beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('serveease_guest_cart', JSON.stringify(CART));
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'alex.rivera@example.com', password: 'demo1234' }),
  });
});

afterEach(cleanup);

async function renderPage(path, route, element) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path={route} element={element} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

async function openWizardForm() {
  const { BookingWizardPage } = await import('../features/booking/BookingWizardPage');
  await renderPage('/booking/tap-leaking', '/booking/:serviceId', <BookingWizardPage />);
  fireEvent.click(await screen.findByRole('button', { name: /continue to address/i }));
  await screen.findByLabelText(/city/i);
}

async function openCartForm() {
  const { CartCheckoutPage } = await import('../features/checkout/CartCheckoutPage');
  await renderPage('/checkout', '/checkout', <CartCheckoutPage />);
  await screen.findByLabelText(/city/i);
}

async function openProfileForm() {
  const { ProfilePage } = await import('../features/profile/ProfilePage');
  await renderPage('/profile', '/profile', <ProfilePage />);
  fireEvent.click(await screen.findByRole('button', { name: /add your first address/i }));
  await screen.findByLabelText(/city/i);
}

const areaFields = () => [/city/i, /state/i, /pin ?code/i].map((label) => screen.getByLabelText(label).value);
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe.each([
  ['booking wizard', openWizardForm],
  ['cart checkout', openCartForm],
  ['profile', openProfileForm],
])('new address form in %s', (_name, openForm) => {
  it('starts empty when no area was chosen', async () => {
    await openForm();
    expect(areaFields()).toEqual(['', '', '']);
  });

  it('starts with the area the user chose', async () => {
    localStorage.setItem('serveease_city', 'Mumbai');
    localStorage.setItem('serveease_locality', 'Bandra West');
    localStorage.setItem('serveease_pincode', '400050');
    await openForm();
    expect(areaFields()).toEqual(['Mumbai', 'Maharashtra', '400050']);
  });
});

describe('profile address form', () => {
  const save = () => fireEvent.click(screen.getByRole('button', { name: /save address/i }));

  it('does not save an incomplete address and names what is missing', async () => {
    const showError = vi.spyOn(toast, 'error');
    await openProfileForm();
    type(/city/i, 'Mumbai');
    type(/pin code/i, '4000');
    save();

    expect(showError).toHaveBeenCalledWith('Please enter: street address, state, 6-digit PIN code');
    expect((await apiRequest('/addresses')).data).toEqual([]);
  });

  it('still needs a label', async () => {
    const showError = vi.spyOn(toast, 'error');
    await openProfileForm();
    type(/address label/i, '');
    type(/street line 1/i, '12 Hill Road');
    type(/city/i, 'Mumbai');
    type(/state/i, 'Maharashtra');
    type(/pin code/i, '400050');
    save();

    expect(showError).toHaveBeenCalledWith('Please enter: address label');
    expect((await apiRequest('/addresses')).data).toEqual([]);
  });
});
