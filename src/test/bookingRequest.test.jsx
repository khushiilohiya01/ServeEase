import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SERVICES } from '../data/servicesData';
import { addDays, toDateKey } from '../lib/dates';

const UUID = expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const SLOT = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:30:00\.000Z$/);

let apiRequest;
let saveBooking; // the store's own method
let createBooking; // a spy on the mock store, so sent() shows what the page asked for

const click = async (name) => fireEvent.click(await screen.findByRole('button', { name }));
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sent = () => createBooking.mock.calls.map(([body]) => body);
const bookings = async () => (await apiRequest('/bookings')).data;

const cartItem = (serviceId, bhk, quantity) => {
  const { name, category, description, pricing } = SERVICES.find((s) => s.id === serviceId);
  return { cartItemId: `${serviceId}-1`, serviceId, name, category, description, pricing, bhk, quantity, price: 1 };
};

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('serveease_guest_cart', JSON.stringify([
    cartItem('full-home-cleaning', '3BHK', 1), cartItem('sofa-cleaning', null, 5),
  ]));
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  const { MockStore } = await import('../lib/mock/store');
  saveBooking = MockStore.prototype.createBooking;
  createBooking = vi.spyOn(MockStore.prototype, 'createBooking');
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
          <Route path="*" element={<p>Next page</p>} />
        </Routes>
      </CartProvider>
    </MemoryRouter>
  );
}

async function openReview() {
  await openPage('/booking/sofa-cleaning?quantity=5');
  await click(/continue to address/i);
  await click(/review booking/i);
}

async function openCart() {
  await openPage('/checkout');
  await screen.findByText(/Flat 402/);
}

describe('what the pages send', () => {
  it('the booking form sends the choice, without prices or names', async () => {
    await openPage('/booking/sofa-cleaning?quantity=5');
    await click(/continue to address/i);
    fireEvent.change(await screen.findByPlaceholderText(/^parking/i), { target: { value: 'Ring twice' } });
    await click(/review booking/i);
    await click(/proceed to checkout/i);
    await screen.findByText('Next page');
    expect(sent()).toEqual([{
      request_id: UUID, service_id: 'sofa-cleaning', bhk: null, quantity: 5, address_id: 1,
      scheduled_at: SLOT, notes: 'Ring twice', payment_method: 'online',
    }]);
  });

  it('the booking form sends a new address in place of a saved one', async () => {
    await openPage('/booking/tap-leaking');
    await click(/continue to address/i);
    await click(/new address/i);
    type(/street line 1/i, '12 Hill Road');
    type(/city/i, 'Mumbai');
    type(/state/i, 'Maharashtra');
    type(/pin code/i, '400050');
    await click(/review booking/i);
    await click(/proceed to checkout/i);
    await screen.findByText('Next page');
    expect(sent()[0]).toMatchObject({ custom_address: { line1: '12 Hill Road', postal_code: '400050' } });
    expect(sent()[0]).not.toHaveProperty('address_id');
  });

  it('the cart sends only the id, size and quantity of each service', async () => {
    await openCart();
    await click('Confirm booking');
    await screen.findByText('Next page');
    expect(sent()).toEqual([{
      request_id: UUID, address_id: 1, scheduled_at: SLOT, notes: '', payment_method: 'pay_after_service',
      cart_items: [
        { serviceId: 'full-home-cleaning', bhk: '3BHK', quantity: 1 },
        { serviceId: 'sofa-cleaning', bhk: null, quantity: 5 },
      ],
    }]);
  });
});

describe('trying again', () => {
  it.each([
    ['booking form', openReview, /proceed to checkout/i],
    ['cart', openCart, 'Confirm booking'],
  ])('the %s books once when the first answer was lost', async (_name, open, button) => {
    createBooking.mockImplementationOnce(function (body) {
      saveBooking.call(this, body);
      throw new Error('The answer was lost');
    });

    await open();
    await click(button);
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(await bookings()).toHaveLength(3); // saved, though the page doesn't know

    await waitFor(() => expect(screen.getByRole('button', { name: button })).toBeEnabled());
    await click(button);
    await screen.findByText('Next page');
    expect(sent()[1]).toEqual(sent()[0]);
    expect(await bookings()).toHaveLength(3);
  });

  it('opening the page again starts a new request', async () => {
    for (let i = 0; i < 2; i += 1) {
      await openReview();
      await click(/proceed to checkout/i);
      await screen.findByText('Next page');
      cleanup();
    }
    expect(new Set(sent().map((body) => body.request_id)).size).toBe(2);
    expect(await bookings()).toHaveLength(4);
  });
});

describe('the date in the cart', () => {
  const dateField = () => document.querySelector('input[type="date"]');

  it('ends 90 days from today', async () => {
    await openCart();
    expect(dateField()).toHaveAttribute('max', toDateKey(addDays(new Date(), 90)));
  });

  it.each([
    ['too far ahead', () => toDateKey(addDays(new Date(), 91)), 'Please choose a date within the next 90 days.'],
    ['in the past', () => toDateKey(addDays(new Date(), -1)), 'That time has already passed. Please choose a later one.'],
    ['empty', () => '', 'Please choose a valid date and time.'],
  ])('is refused when it is %s', async (_name, day, message) => {
    const showError = vi.spyOn(toast, 'error');
    await openCart();
    fireEvent.change(dateField(), { target: { value: day() } });
    expect(screen.getByRole('button', { name: '06:00 PM - 08:00 PM' })).toBeDisabled();
    await click('Confirm booking');
    expect(showError).toHaveBeenCalledWith(message);
    expect(sent()).toEqual([]);
  });
});
