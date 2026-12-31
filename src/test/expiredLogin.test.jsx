import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const EXPIRED = 'Your login has expired. Please sign in again.';
const RAHUL = { id: 1, full_name: 'Rahul Sharma', email: 'rahul@example.com', phone: '' };

const reply = (status, body) => new Response(JSON.stringify(body), { status });
const ok = (data) => reply(200, { data });
const refused = () => reply(401, { message: 'Please sign in to continue', errors: null });

let answers; // 'METHOD /path' -> function that returns the response
let sent; // every request, as { name, token }
let auth;
let cart;
let apiRequest;

beforeEach(async () => {
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  localStorage.clear();
  localStorage.setItem('serveease_token', 'old-token');
  sent = [];
  answers = {
    'GET /auth/me': () => ok(RAHUL),
    'POST /auth/login': () => ok({ token: 'new-token', user: RAHUL }),
    'POST /auth/logout': () => ok(null),
  };
  vi.stubGlobal('fetch', vi.fn(async (url, { method = 'GET', headers } = {}) => {
    const name = `${method} ${url.replace('https://api.example.test', '')}`;
    sent.push({ name, token: headers.Authorization });
    return (answers[name] ?? refused)();
  }));
  vi.stubGlobal('matchMedia', () => ({ matches: true })); // the pop-up messages ask about reduced motion
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
});

afterEach(async () => {
  (await import('react-hot-toast')).default.remove();
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function openApp(path) {
  const { Toaster } = await import('react-hot-toast');
  const { AuthProvider, useAuth } = await import('../context/AuthContext');
  const { CartProvider, useCart } = await import('../context/CartContext');
  const { ProtectedRoute } = await import('../components/layout/ProtectedRoute');
  const { LoginPage } = await import('../features/auth/LoginPage');
  const { ProfilePage } = await import('../features/profile/ProfilePage');

  function Page({ name }) {
    auth = useAuth();
    cart = useCart();
    const { pathname, search } = useLocation();
    return <p>{`${name} ${pathname}${search} ${auth.user?.full_name ?? 'nobody'}`}</p>;
  }

  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/services" element={<Page name="Public" />} />
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route path="/bookings" element={<Page name="Private" />} />
              <Route path="/profile" element={<ProfilePage />} />
            </Route>
          </Routes>
        </CartProvider>
        <Toaster />
      </AuthProvider>
    </MemoryRouter>
  );
}

const ask = (path, options) => act(() => apiRequest(path, options).catch((err) => err));
const loginForm = () => screen.findByLabelText(/^email address/i);
const messages = () => screen.queryAllByText(EXPIRED);
const savedToken = () => localStorage.getItem('serveease_token');

async function signIn() {
  fireEvent.change(await loginForm(), { target: { value: RAHUL.email } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'demopassword' } });
  fireEvent.submit(screen.getByLabelText(/^email address/i).closest('form'));
}

describe('when the login has expired', () => {
  it('goes to login with a message, and back to the same page afterwards', async () => {
    await openApp('/bookings?status=pending');
    await screen.findByText('Private /bookings?status=pending Rahul Sharma');
    await ask('/bookings');

    await loginForm();
    expect(messages()).toHaveLength(1);
    expect(savedToken()).toBeNull();

    await signIn();
    expect(await screen.findByText('Private /bookings?status=pending Rahul Sharma')).toBeInTheDocument();
    expect(savedToken()).toBe('new-token');
  });

  it('says so when the app opens too', async () => {
    answers['GET /auth/me'] = refused;
    await openApp('/bookings');
    await loginForm();
    expect(messages()).toHaveLength(1);
  });

  it('shows one message when several requests fail together', async () => {
    await openApp('/bookings');
    await screen.findByText(/^Private/);
    await act(() => Promise.allSettled(['/bookings', '/payments', '/addresses'].map((path) => apiRequest(path))));
    await loginForm();
    expect(messages()).toHaveLength(1);
  });

  it('shows no second message from the page that sent the request', async () => {
    answers['GET /addresses'] = () => ok([]);
    await openApp('/profile');
    fireEvent.click(await screen.findByRole('button', { name: /save profile/i }));
    await loginForm();
    expect(screen.getAllByRole('status').map((toast) => toast.textContent)).toEqual([EXPIRED]);
  });

  it.each([['Delete address'], ['Set Default']])('shows no second message from "%s" in the profile', async (name) => {
    answers['GET /addresses'] = () => ok([{ id: 1, label: 'Office', line1: '7 Lake View', is_default: false }]);
    await openApp('/profile');
    fireEvent.click(await screen.findByRole('button', { name }));
    await loginForm();
    expect(screen.getAllByRole('status').map((toast) => toast.textContent)).toEqual([EXPIRED]);
  });

  it('stays on a public page and keeps the cart', async () => {
    await openApp('/services?q=tap');
    await screen.findByText('Public /services?q=tap Rahul Sharma');
    const { SERVICES } = await import('../data/servicesData');
    act(() => cart.addToCart(SERVICES[0]));
    await ask('/bookings');
    expect(await screen.findByText('Public /services?q=tap nobody')).toBeInTheDocument();
    expect(messages()).toHaveLength(1);
    expect(cart.items.map((item) => item.serviceId)).toEqual([SERVICES[0].id]);
    expect(JSON.parse(localStorage.getItem('serveease_guest_cart'))).toHaveLength(1);
  });

  it('keeps a newer login that another tab has saved', async () => {
    await openApp('/bookings');
    await screen.findByText(/^Private/);
    localStorage.setItem('serveease_token', 'token-from-another-tab');
    await ask('/bookings');
    await loginForm();
    expect(savedToken()).toBe('token-from-another-tab');
  });
});

describe('keeps the login', () => {
  beforeEach(async () => {
    await openApp('/services');
    await screen.findByText(/^Public .* Rahul Sharma$/);
  });

  const expectStillLoggedIn = (token) => {
    expect(screen.getByText(/^Public .* Rahul Sharma$/)).toBeInTheDocument();
    expect(messages()).toHaveLength(0);
    expect(savedToken()).toBe(token);
  };

  it('after a wrong password', async () => {
    answers['POST /auth/login'] = () => reply(401, { message: 'Incorrect email or password' });
    const err = await act(() => auth.login({ email: RAHUL.email, password: 'wrong' }).catch((e) => e));
    expect(err.message).toBe('Incorrect email or password');
    expectStillLoggedIn('old-token');
  });

  it('after a late 401 for an older token', async () => {
    let answerLate;
    answers['GET /bookings'] = () => new Promise((resolve) => { answerLate = () => resolve(refused()); });
    const late = apiRequest('/bookings').catch((err) => err);
    await act(() => auth.login({ email: RAHUL.email, password: 'demopassword' }));
    await act(async () => { answerLate(); await late; });
    expectStillLoggedIn('new-token');
  });

  it.each([['refuses', refused], ['accepts', () => ok({ ...RAHUL, full_name: 'Someone Else' })]])(
    'after a late session check that %s an older token', async (_name, answer) => {
      let answerLate;
      answers['GET /auth/me'] = () => new Promise((resolve) => { answerLate = () => resolve(answer()); });
      let check;
      act(() => { check = auth.refreshSession(); });
      await act(() => auth.login({ email: RAHUL.email, password: 'demopassword' }));
      await act(async () => { answerLate(); await check; });
      expectStillLoggedIn('new-token');
    }
  );
});

it('logging out shows no message, even if the server answers 401', async () => {
  answers['POST /auth/logout'] = refused;
  await openApp('/services');
  await screen.findByText(/^Public .* Rahul Sharma$/);
  await act(() => auth.logout());
  expect(screen.getByText('Public /services nobody')).toBeInTheDocument();
  expect(messages()).toHaveLength(0);
});

it('sends the token only to requests that need it', async () => {
  await openApp('/services');
  await screen.findByText(/^Public .* Rahul Sharma$/);
  await act(() => auth.register({ ...RAHUL, password: 'demopassword' }).catch(() => {}));
  await act(() => auth.login({ email: RAHUL.email, password: 'demopassword' }));
  await ask('/addresses');
  await act(() => auth.logout());
  expect(sent.filter(({ token }) => token).map(({ name, token }) => `${name} ${token}`))
    .toEqual(['GET /auth/me Bearer old-token', 'GET /addresses Bearer new-token']);
});

it('the mock store shows no message, as before', async () => {
  vi.stubEnv('VITE_API_BASE_URL', '');
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
  await openApp('/bookings');
  await loginForm();
  expect((await ask('/bookings')).status).toBe(401);
  expect(messages()).toHaveLength(0);
  expect(fetch).not.toHaveBeenCalled();
});
