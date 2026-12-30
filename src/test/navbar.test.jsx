import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// logs in, opens the page and then the menu used on phones and tablets
beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  const { apiRequest } = await import('../lib/apiClient');
  const { setAuthToken } = await import('../lib/authToken');
  const { AuthProvider } = await import('../context/AuthContext');
  const { CartProvider } = await import('../context/CartContext');
  const { Navbar } = await import('../components/layout/Navbar');
  const { data } = await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'rahul.sharma@example.com', password: 'demopassword' }),
  });
  setAuthToken(data.token);
  render(
    <MemoryRouter>
      <AuthProvider>
        <CartProvider>
          <Navbar />
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Open navigation menu' }));
  await screen.findByRole('button', { name: /^sign out/i });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('links to every account page from the menu', () => {
  const links = ['Dashboard', 'Bookings', 'Payments', 'Profile & Address'].map((name) =>
    screen.getByRole('link', { name }).getAttribute('href')
  );
  expect(links).toEqual(['/dashboard', '/bookings', '/payments', '/profile']);
});

it('closes and lets the page scroll again when the screen becomes desktop size', async () => {
  const resizeTo = (width) => {
    vi.stubGlobal('innerWidth', width);
    fireEvent(window, new Event('resize'));
  };
  expect(document.body.style.overflow).toBe('hidden');

  resizeTo(1023);
  expect(document.body.style.overflow).toBe('hidden');

  resizeTo(1024);
  expect(document.body.style.overflow).toBe('');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Close menu' })).not.toBeInTheDocument());
});
