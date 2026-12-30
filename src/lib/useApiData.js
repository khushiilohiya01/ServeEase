import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './apiClient';

// Loads one endpoint. Only the latest request can change what the page shows.
// data is initialData until something loads, so pass [] for lists.
export function useApiData(endpoint, initialData = null) {
  const [initial] = useState(initialData);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ request: null, data: initial, error: null });
  const request = `${attempt} ${endpoint}`;

  useEffect(() => {
    let isLatest = true;
    apiRequest(endpoint).then(
      (res) => isLatest && setResult({ request, data: res?.data ?? initial, error: null }),
      (error) => isLatest && setResult((prev) => ({ request, data: prev.data, error }))
    );
    return () => {
      isLatest = false;
    };
  }, [endpoint, request, initial]);

  const isLoading = result.request !== request;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const setData = useCallback((update) => setResult((prev) => ({ ...prev, data: update(prev.data) })), []);

  // after a failure, data is still the last good answer, so check error first
  return { data: result.data, error: isLoading ? null : result.error, isLoading, retry, setData };
}
