import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const RAHUL = { email: 'rahul.sharma@example.com', password: 'demopassword' };

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });

async function restartApp() {
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
}

beforeEach(async () => {
  localStorage.clear();
  await restartApp();
});

afterEach(cleanup);

async function openApp(path) {
  const { AuthProvider, useAuth } = await import('../context/AuthContext');
  const { AuthModal } = await import('../components/auth/AuthModal');
  const { ProtectedRoute } = await import('../components/layout/ProtectedRoute');
  const { LoginPage } = await import('../features/auth/LoginPage');
  const { SignupPage } = await import('../features/auth/SignupPage');
  const { ProfilePage } = await import('../features/profile/ProfilePage');

  function Home() {
    const { openAuthModal } = useAuth();
    return (
      <>
        <button onClick={() => openAuthModal('signin')}>Open sign in</button>
        <button onClick={() => openAuthModal('create')}>Open create account</button>
      </>
    );
  }

  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AuthModal />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<p>Dashboard page</p>} />
            <Route path="/bookings" element={<p>Bookings page</p>} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
}

const openLoginPage = () => openApp('/login');
const openSignupPage = () => openApp('/signup');
const openModal = async (button) => {
  await openApp('/');
  fireEvent.click(screen.getByRole('button', { name: button }));
};
const openLoginModal = () => openModal('Open sign in');
const openSignupModal = () => openModal('Open create account');

const LOGIN_FORMS = [['login page', openLoginPage], ['login pop-up', openLoginModal]];
const SIGNUP_FORMS = [['signup page', openSignupPage], ['signup pop-up', openSignupModal]];

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.submit(screen.getByLabelText(/^email address/i).closest('form'));

const fillLogin = ({ email, password }) => {
  type(/^email address/i, email);
  type(/^password/i, password);
};
const fillSignup = (fields = {}) => {
  const values = { name: 'Asha Rao', email: 'asha@example.com', password: 'longenough', ...fields };
  type(/full name/i, values.name);
  type(/^email address/i, values.email);
  type(/^password/i, values.password);
  type(/confirm password/i, values.confirm ?? values.password);
  fireEvent.click(screen.getByLabelText(/i agree/i));
};

describe.each(LOGIN_FORMS)('%s', (_name, openForm) => {
  it('has no mobile number option', async () => {
    await openForm();
    expect(screen.queryByText(/mobile/i)).not.toBeInTheDocument();
  });

  it('still logs in with a demo account', async () => {
    await openForm();
    fillLogin({ email: 'alex.rivera@example.com', password: 'demo1234' });
    submit();
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
  });
});

describe.each(SIGNUP_FORMS)('%s', (_name, openForm) => {
  it('has no mobile number option', async () => {
    await openForm();
    expect(screen.queryByText(/mobile/i)).not.toBeInTheDocument();
  });

  it.each([['+91 98765 00000'], ['']])('creates an account with the optional phone "%s"', async (phone) => {
    await openForm();
    fillSignup();
    type(/phone number \(optional\)/i, phone);
    submit();
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    const { data } = await apiRequest('/auth/me');
    expect(data).toMatchObject({ full_name: 'Asha Rao', email: 'asha@example.com', phone });
  });
});

describe('redirect after login', () => {
  it('goes back to the page that asked for a login', async () => {
    await openApp('/bookings');
    await screen.findByLabelText(/^email address/i);
    fillLogin(RAHUL);
    submit();
    expect(await screen.findByText('Bookings page')).toBeInTheDocument();
  });

  it('never leaves the site', async () => {
    await openApp('/login?redirect=//evil.example');
    fillLogin(RAHUL);
    submit();
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
  });
});

describe('checking the session when the app opens', () => {
  const respond = (status, body) => new Response(JSON.stringify(body), { status });

  beforeEach(async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
    vi.stubEnv('VITE_ENABLE_MOCK_FALLBACK', 'false');
    vi.stubGlobal('fetch', vi.fn());
    localStorage.setItem('serveease_token', 'saved-token');
    await restartApp();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ['the server fails', () => fetch.mockResolvedValueOnce(respond(500, { message: 'Server error' }))],
    ['the network is down', () => fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
  ])('keeps the login and offers a retry when %s', async (_name, failOnce) => {
    failOnce();
    fetch.mockResolvedValue(respond(200, { data: { id: 1, full_name: 'Rahul Sharma' } }));
    await openApp('/bookings');

    fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Bookings page')).toBeInTheDocument();
    expect(localStorage.getItem('serveease_token')).toBe('saved-token');
  });

  it('logs out when the server says the login is no longer valid', async () => {
    fetch.mockResolvedValue(respond(401, { message: 'Token expired' }));
    await openApp('/bookings');
    expect(await screen.findByLabelText(/^email address/i)).toBeInTheDocument();
    expect(localStorage.getItem('serveease_token')).toBeNull();
  });
});

const expectError = (label, message) =>
  expect(screen.getByLabelText(label)).toHaveAccessibleDescription(message);

describe.each(LOGIN_FORMS)('%s checks', (_name, openForm) => {
  it('shows an error beside each field', async () => {
    await openForm();
    submit();
    expectError(/^email address/i, 'Please enter a valid email address');
    expectError(/^password/i, 'Please enter your password');
  });

  it('sends a short password to the server instead of rejecting it', async () => {
    await openForm();
    fillLogin({ email: RAHUL.email, password: '123' });
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect/i);
  });
});

describe.each(SIGNUP_FORMS)('%s checks', (_name, openForm) => {
  it('shows an error beside each field', async () => {
    await openForm();
    submit();
    expectError(/full name/i, 'Full name must be at least 2 characters');
    expectError(/^email address/i, 'Please enter a valid email address');
    expectError(/^password/i, 'Password must be at least 8 characters long');
    expectError(/confirm password/i, 'Please confirm your password');
    expectError(/i agree/i, 'Please agree to the Terms of Service and Privacy Policy to continue');
  });

  it('needs an 8 character password, and the hint says so', async () => {
    await openForm();
    fillSignup({ password: 'seven77' });
    submit();
    expect(screen.getByText('Too short (min 8)')).toBeInTheDocument();
    expectError(/^password/i, 'Password must be at least 8 characters long');
  });

  it('needs both passwords to match', async () => {
    await openForm();
    fillSignup({ confirm: 'different1' });
    submit();
    expectError(/confirm password/i, 'Passwords do not match');
  });
});

describe.each(LOGIN_FORMS)('%s with wrong details', (_name, openForm) => {
  it.each([
    ['email', { email: 'nobody@example.com', password: 'demopassword' }],
    ['password', { email: RAHUL.email, password: 'wrong-password' }],
  ])('does not say that the %s was the wrong part', async (_field, details) => {
    await openForm();
    fillLogin(details);
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect email or password');
  });
});

describe('profile', () => {
  beforeEach(() => send('POST', '/auth/login', RAHUL));

  it('keeps the new name and phone after a refresh', async () => {
    await openApp('/profile');
    fireEvent.change(await screen.findByLabelText(/full name/i), { target: { value: 'Rahul Verma' } });
    type(/phone number/i, '+91 90000 00000');
    fireEvent.click(screen.getByRole('button', { name: /save profile/i }));
    await vi.waitFor(async () => {
      expect((await apiRequest('/auth/me')).data.full_name).toBe('Rahul Verma');
    });

    cleanup();
    await restartApp();
    await openApp('/profile');
    expect(await screen.findByLabelText(/full name/i)).toHaveValue('Rahul Verma');
    expect(screen.getByLabelText(/phone number/i)).toHaveValue('+91 90000 00000');
  });

  it('changes only the name and phone', async () => {
    const { data: before } = await apiRequest('/auth/me');
    const { data } = await send('PATCH', '/auth/me', {
      full_name: 'Rahul Verma', phone: '', id: 99, email: 'new@example.com', status: 'admin', password: 'changed-password',
    });
    expect(data).toEqual({ ...before, full_name: 'Rahul Verma', phone: '' });
    // the old email and password still work
    await expect(send('POST', '/auth/login', RAHUL)).resolves.toBeTruthy();
  });

  it('refuses an empty name', async () => {
    await expect(send('PATCH', '/auth/me', { full_name: '  ' })).rejects.toMatchObject({ status: 400 });
  });

  it('needs a login', async () => {
    await send('POST', '/auth/logout');
    await expect(send('PATCH', '/auth/me', { full_name: 'Someone' })).rejects.toMatchObject({ status: 401 });
  });
});

it.each(LOGIN_FORMS)('%s has no "Forgot password" or "Remember me"', async (_name, openForm) => {
  await openForm();
  expect(screen.queryByText(/forgot password/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/remember me/i)).not.toBeInTheDocument();
});
