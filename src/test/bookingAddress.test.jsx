import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

let apiRequest;
let BookingWizardPage;

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

// logs in as Rahul, who already has saved addresses, and opens the address step
async function openAddressStep() {
  render(
    <MemoryRouter initialEntries={['/booking/tap-leaking']}>
      <Routes>
        <Route path="/booking/:serviceId" element={<BookingWizardPage />} />
        <Route path="/checkout/:bookingId" element={<div>Checkout page</div>} />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: /continue to address/i }));
  fireEvent.click(await screen.findByRole('button', { name: /new address/i }));
}

async function confirmAndGetBooking() {
  fireEvent.click(await screen.findByRole('button', { name: /proceed to checkout/i }));
  await screen.findByText('Checkout page');
  const { data } = await apiRequest('/bookings');
  return data[0];
}

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  ({ BookingWizardPage } = await import('../features/booking/BookingWizardPage'));
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
});

afterEach(cleanup);

describe('booking wizard address', () => {
  it('books the address being typed, even if it was not saved first', async () => {
    await openAddressStep();
    type(/street line 1/i, '12 Hill Road');
    type(/city/i, 'Mumbai');
    type(/state/i, 'Maharashtra');
    type(/pin code/i, '400050');
    click(/review booking/i);

    const booking = await confirmAndGetBooking();
    expect(booking.address_snapshot).toMatchObject({
      line1: '12 Hill Road',
      city: 'Mumbai',
      state: 'Maharashtra',
      postal_code: '400050',
    });
  });

  it('books the saved address when the user goes back and picks one', async () => {
    await openAddressStep();
    type(/street line 1/i, '12 Hill Road');
    type(/city/i, 'Mumbai');
    type(/state/i, 'Maharashtra');
    type(/pin code/i, '400050');
    click(/review booking/i);
    expect(await screen.findByText(/Home: 12 Hill Road/)).toBeInTheDocument();

    click(/back to address/i);
    fireEvent.click(await screen.findByRole('button', { name: /use saved/i }));
    fireEvent.click(screen.getByText('Office'));
    click(/review booking/i);

    expect(await screen.findByText(/Office: Tower B/)).toBeInTheDocument();
    const booking = await confirmAndGetBooking();
    expect(booking.address_id).toBe(2);
  });

  it('stays on the address step and names what is missing', async () => {
    const showError = vi.spyOn(toast, 'error');
    await openAddressStep();
    type(/city/i, 'Mumbai');
    type(/state/i, ' ');
    type(/pin code/i, '4000');
    click(/review booking/i);

    expect(showError).toHaveBeenCalledWith('Please enter: street address, state, 6-digit PIN code');
    expect(screen.getByLabelText(/street line 1/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /proceed to checkout/i })).not.toBeInTheDocument();
  });
});
