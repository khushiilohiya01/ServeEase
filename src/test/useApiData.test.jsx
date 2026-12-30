import { it, expect, afterEach, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import * as apiClient from '../lib/apiClient';
import { ApiError } from '../lib/apiError';
import { useApiData } from '../lib/useApiData';

const down = new ApiError('Server is down', 503);

// requests wait here until the test answers them
function holdRequests() {
  const requests = {};
  vi.spyOn(apiClient, 'apiRequest').mockImplementation(
    (endpoint) => new Promise((resolve, reject) => {
      requests[endpoint] = { resolve, reject };
    })
  );
  return requests;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(['resolve', 'reject'])('ignores an older request that ends last (%s)', async (ending) => {
  const requests = holdRequests();
  const { result, rerender } = renderHook(({ endpoint }) => useApiData(endpoint), {
    initialProps: { endpoint: '/bookings' },
  });
  rerender({ endpoint: '/bookings?status=pending' });

  await act(async () => requests['/bookings?status=pending'].resolve({ data: 'new' }));
  await act(async () => requests['/bookings'][ending](ending === 'reject' ? down : { data: 'old' }));
  expect(result.current).toMatchObject({ data: 'new', error: null, isLoading: false });
});

it('can add to a list that failed to load, and keeps the addition if the retry fails too', async () => {
  const requests = holdRequests();
  const { result } = renderHook(() => useApiData('/addresses', []));
  await act(async () => requests['/addresses'].reject(down));
  expect(result.current).toMatchObject({ data: [], error: down, isLoading: false });

  act(() => result.current.setData((list) => [...list, 'new address']));
  expect(result.current).toMatchObject({ data: ['new address'], error: down });

  act(() => result.current.retry());
  expect(result.current).toMatchObject({ error: null, isLoading: true });
  await act(async () => requests['/addresses'].reject(down));
  expect(result.current).toMatchObject({ data: ['new address'], error: down });
});
