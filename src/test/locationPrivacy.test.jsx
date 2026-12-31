import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';
import { AppShell } from '../components/layout/AppShell';
import { BookingWizardPage } from '../features/booking/BookingWizardPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { apiRequest } from '../lib/apiClient';

const NOTICE = "Using your location sends your coordinates to OpenStreetMap to find the address.";

const watchPosition = vi.fn();
const queryPermission = vi.fn();
const click = async (name) => fireEvent.click((await screen.findAllByRole('button', { name }))[0]);

// a browser that would give Koramangala's position as soon as it was asked
beforeEach(async () => {
  localStorage.clear();
  watchPosition.mockReset().mockImplementation((onPosition) => {
    setTimeout(() => onPosition({ coords: { latitude: 12.9352, longitude: 77.6245, accuracy: 20 } }));
    return 1;
  });
  queryPermission.mockReset().mockResolvedValue({ state: 'prompt' });
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ address: { road: 'Hill Road', suburb: 'Koramangala', city: 'Bengaluru', state: 'Karnataka', postcode: '560034' } }),
  }));
  vi.stubGlobal('navigator', Object.create(navigator, {
    geolocation: { value: { watchPosition, clearWatch: vi.fn() } },
    permissions: { value: { query: queryPermission } },
  }));
  await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

function openApp(path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/" element={<p>Home page</p>} />
              <Route path="/booking/:serviceId" element={<BookingWizardPage />} />
              <Route path="/profile" element={<ProfilePage />} />
            </Route>
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

function expectNoLookup() {
  expect(queryPermission).not.toHaveBeenCalled();
  expect(watchPosition).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
}

it('does not look for the visitor on a first visit, and keeps the default area', async () => {
  openApp();
  expect((await screen.findAllByRole('button', { name: /^current location: Koramangala, Bengaluru/i })).length).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expectNoLookup();
});

it('uses the location only after the button in the pop-up is clicked', async () => {
  openApp();
  await click(/^current location: Koramangala, Bengaluru/i);
  expect(await screen.findByText(NOTICE)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' }))
    .toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  expectNoLookup();

  await click('Use my current location');
  await vi.waitFor(() => expect(localStorage.getItem('serveease_locality')).toBe('Koramangala'));
  expect(watchPosition).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toMatch(/^https:\/\/nominatim\.openstreetmap\.org\/reverse/);
  expect(localStorage.getItem('serveease_location_checked')).toBeNull();
});

it.each([
  ['booking form', '/booking/tap-leaking', 'Continue to Address', 'Use My Location'],
  ['profile', '/profile', 'Add Address', 'Use My Current Location'],
])('explains the lookup next to the button in the %s', async (_name, path, opener, button) => {
  openApp(path);
  await click(opener);
  await screen.findByRole('button', { name: button });
  expect(screen.getByText(NOTICE)).toBeInTheDocument();
  expectNoLookup();

  await click(button);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
});

it.each([
  ['the mock store', '', /account, addresses and bookings are saved in this browser, not on a server/, /database/],
  ['an API', 'https://api.example', /account, addresses and bookings are saved in the server's database/, /not on a server/],
])('says in the privacy policy where data is saved with %s', async (_name, url, expected, wrong) => {
  vi.stubEnv('VITE_API_BASE_URL', url);
  vi.resetModules();
  const { AuthProvider } = await import('../context/AuthContext');
  const { Footer } = await import('../components/layout/Footer');
  localStorage.clear(); // logged out, so nothing is asked of the API
  render(<MemoryRouter><AuthProvider><Footer /></AuthProvider></MemoryRouter>);
  await click('Privacy Policy');
  expect(await screen.findByText(expected)).toHaveTextContent(/your coordinates are sent to OpenStreetMap/);
  expect(screen.queryByText(wrong)).not.toBeInTheDocument();
});

it('says in the privacy policy that this is the user’s choice', async () => {
  openApp();
  await click('Privacy Policy');
  expect(await screen.findByText(/If you choose to use your location, your coordinates are sent to OpenStreetMap/)).toBeInTheDocument();
});
