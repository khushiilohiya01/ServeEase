import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const NEW_ADDRESS = { label: 'Gym', line1: '12 Hill Road', city: 'Mumbai', state: 'Maharashtra', postal_code: '400050' };
const HOME = 1;
const OFFICE = 2;

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const login = (email, password) => send('POST', '/auth/login', { email, password });
const defaults = async () => (await apiRequest('/addresses')).data.filter((a) => a.is_default).map((a) => a.label);

async function restartApp() {
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
}

// logs in as Rahul, whose default address is Home and who also has an Office
beforeEach(async () => {
  localStorage.clear();
  await restartApp();
  await login('rahul.sharma@example.com', 'demopassword');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = async (name) => fireEvent.click((await screen.findAllByRole('button', { name }))[0]);

function fillAddress() {
  type(/address label|^label/i, 'Gym');
  type(/street line 1/i, NEW_ADDRESS.line1);
  type(/city/i, NEW_ADDRESS.city);
  type(/state/i, NEW_ADDRESS.state);
  type(/pin code/i, NEW_ADDRESS.postal_code);
}

async function openPage(path) {
  const { AuthProvider } = await import('../context/AuthContext');
  const { BookingWizardPage } = await import('../features/booking/BookingWizardPage');
  const { ProfilePage } = await import('../features/profile/ProfilePage');
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/booking/:serviceId" element={<BookingWizardPage />} />
          <Route path="*" element={<p>Booked</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('the store keeps exactly one default address', () => {
  it('when the default is deleted', async () => {
    await send('DELETE', `/addresses/${HOME}`);
    expect(await defaults()).toEqual(['Office']);
    await send('DELETE', `/addresses/${OFFICE}`);
    expect(await defaults()).toEqual([]);
  });

  it('when another address is deleted', async () => {
    await send('DELETE', `/addresses/${OFFICE}`);
    expect(await defaults()).toEqual(['Home']);
  });

  it('when addresses are added or changed', async () => {
    await send('POST', '/addresses', NEW_ADDRESS);
    expect(await defaults()).toEqual(['Home']);
    await send('PATCH', `/addresses/${OFFICE}`, { is_default: true });
    expect(await defaults()).toEqual(['Office']);
    await send('POST', '/addresses', { ...NEW_ADDRESS, is_default: true });
    expect(await defaults()).toEqual(['Gym']);
  });

  it('when the default is switched off', async () => {
    await send('PATCH', `/addresses/${HOME}`, { is_default: false });
    expect(await defaults()).toHaveLength(1);
  });

  it.each([
    ['no default', false, ['Home']],
    ['two defaults', true, ['Home']],
  ])('when older saved addresses have %s', async (_name, is_default, expected) => {
    await send('PATCH', `/addresses/${HOME}`, { label: 'Home' }); // saves the list
    const saved = JSON.parse(localStorage.getItem('serveease_mock_addresses'));
    localStorage.setItem('serveease_mock_addresses', JSON.stringify(saved.map((a) => ({ ...a, is_default }))));
    await restartApp();
    expect(await defaults()).toEqual(expected);
  });

  it("without touching another customer's default", async () => {
    await login('alex.rivera@example.com', 'demo1234');
    await send('POST', '/addresses', NEW_ADDRESS);
    expect(await defaults()).toEqual(['Gym']);
    await login('rahul.sharma@example.com', 'demopassword');
    await send('DELETE', `/addresses/${HOME}`);
    expect(await defaults()).toEqual(['Office']);
    await login('alex.rivera@example.com', 'demo1234');
    expect(await defaults()).toEqual(['Gym']);
  });
});

describe('the profile page shows the default the store saved', () => {
  // the only Default badge is next to this address label
  const expectDefault = (label) =>
    vi.waitFor(() => expect(screen.getAllByText('Default').map((b) => b.parentElement.textContent)).toEqual([`${label}Default`]));

  beforeEach(async () => {
    await openPage('/profile');
    await screen.findByText(/Tower B/);
  });

  it('after the default is deleted', async () => {
    await click('Delete address');
    await expectDefault('Office');
    expect(screen.queryByText(/Flat 402/)).not.toBeInTheDocument();
  });

  it('after a new default is added', async () => {
    await click('Add Address');
    fillAddress();
    fireEvent.click(screen.getByLabelText('Set as my default booking address'));
    await click('Save Address');
    await expectDefault('Gym');
  });

  it('after another address is made the default', async () => {
    await click('Set Default');
    await expectDefault('Office');
  });

  it('and still shows a new address if the list then fails to load', async () => {
    const { MockStore } = await import('../lib/mock/store');
    await click('Add Address');
    fillAddress();
    // the first call is the store checking for a first address, the second is the page
    const { listAddresses } = MockStore.prototype;
    vi.spyOn(MockStore.prototype, 'listAddresses')
      .mockImplementationOnce(listAddresses)
      .mockImplementationOnce(() => { throw new Error('Server is down'); });
    await click('Save Address');
    expect(await screen.findByText("We couldn't load your addresses")).toBeInTheDocument();
    expect(screen.getByText('12 Hill Road')).toBeInTheDocument();
  });
});

describe('an address added in the booking form', () => {
  it.each([
    ['saved to the address book', ['Save Address to Bookings', 'Review Booking']],
    ['used without saving it first', ['Review Booking']],
  ])('does not replace the default when %s', async (_name, buttons) => {
    await openPage('/booking/tap-leaking');
    await click('Continue to Address');
    await click('New Address');
    fillAddress();
    for (const name of [...buttons, 'Proceed to Checkout']) await click(name);
    await screen.findByText('Booked');
    expect((await apiRequest('/bookings')).data[0].address_snapshot.line1).toBe('12 Hill Road');
    expect(await defaults()).toEqual(['Home']);
  });
});
