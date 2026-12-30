import { ApiError } from './apiError';
import { getAuthToken } from './authToken';
import { handleMockRequest } from './mock/handleMockRequest';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
// only fall back to local data when a real API is down if explicitly asked to,
// otherwise users could end up "booking" against fake data without knowing
const ALLOW_MOCK_FALLBACK = import.meta.env.VITE_ENABLE_MOCK_FALLBACK === 'true';

// Every endpoint responds with { data }, whether it comes from the real API or the mock store.
export async function apiRequest(endpoint, options = {}) {
  if (!BASE_URL) return handleMockRequest(endpoint, options);

  const token = getAuthToken();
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
    if (ALLOW_MOCK_FALLBACK) return handleMockRequest(endpoint, options);
    throw new ApiError('Unable to connect to the API service. Please verify your network connection.', 503);
  }

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new ApiError(
      errorData.message || `Request failed with status ${res.status}`,
      res.status,
      errorData.errors || null
    );
  }

  return res.status === 204 ? { data: null } : res.json();
}
