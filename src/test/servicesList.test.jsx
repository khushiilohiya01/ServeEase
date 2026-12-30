import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CartProvider } from '../context/CartContext';
import { ServicesListPage } from '../features/services/ServicesListPage';
import * as apiClient from '../lib/apiClient';
import { ApiError } from '../lib/apiError';

const oneService = (name) => ({
  data: [{ id: name, name, category: 'ac', durationMins: 30, pricing: { kind: 'quote' } }],
});

function openServices(path) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <CartProvider>
        <ServicesListPage />
      </CartProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  // jsdom has no IntersectionObserver, which the service cards use to slide in
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the newest search when an older one answers last', async () => {
  const answer = {};
  vi.spyOn(apiClient, 'apiRequest').mockImplementation(
    (endpoint) => new Promise((resolve) => {
      answer[new URLSearchParams(endpoint.split('?')[1]).get('q')] = resolve;
    })
  );
  openServices('/services?q=fan');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'leak' } });
  await vi.waitFor(() => expect(answer).toHaveProperty('leak'));

  await act(async () => answer.leak(oneService('Tap leaking')));
  await act(async () => answer.fan(oneService('Fan repair')));
  expect(screen.getByText('Tap leaking')).toBeInTheDocument();
  expect(screen.queryByText('Fan repair')).not.toBeInTheDocument();
});

it('loads the services again after a failure when asked to', async () => {
  vi.spyOn(apiClient, 'apiRequest')
    .mockRejectedValueOnce(new ApiError('Server is down', 503))
    .mockResolvedValueOnce(oneService('Tap leaking'));
  openServices('/services');
  fireEvent.click(await screen.findByRole('button', { name: 'Try Again' }));
  expect(await screen.findByText('Tap leaking')).toBeInTheDocument();
});
