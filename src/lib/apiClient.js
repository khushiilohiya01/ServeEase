import { ApiError } from './apiError';
import { dropExpiredToken, getAuthToken } from './authToken';
import { handleMockRequest } from './mock/handleMockRequest';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

// Without an API, everything is kept in this browser by the mock store
export const HAS_API = Boolean(BASE_URL);

// These work without a login. As they never send the token, a 401 from them,
// such as a wrong password, can't be mistaken for an expired login.
const NO_TOKEN = ['/auth/login', '/auth/register', '/auth/logout'];

let onExpiredLogin = () => {};

export function setExpiredLoginHandler(handler) {
  onExpiredLogin = handler;
}

// Every endpoint responds with { data }, whether it comes from the real API or the mock store.
export async function apiRequest(endpoint, options = {}) {
  if (!BASE_URL) return handleMockRequest(endpoint, options);

  const token = NO_TOKEN.includes(endpoint) ? null : getAuthToken();
  const url = `${BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  let res;
  try {
    res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError('Unable to connect to the API service. Please verify your network connection.', 503);
  }

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    const error = new ApiError(
      errorData.message || `Request failed with status ${res.status}`,
      res.status,
      errorData.errors || null
    );
    if (res.status === 401 && token) {
      error.isExpiredLogin = true;
      // dropping the token first means that other requests that sent it do nothing here
      if (token === getAuthToken()) {
        dropExpiredToken();
        onExpiredLogin();
      }
    }
    throw error;
  }

  return res.status === 204 ? { data: null } : res.json();
}
