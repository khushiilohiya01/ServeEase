import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AuthProvider } from '../context/AuthContext';
import { LocationModal } from '../components/location/LocationModal';
import { getCurrentCoords } from '../lib/geolocation';

const PAST_THE_WAIT = 13_000;

const clearWatch = vi.fn();
let sendPosition;
let sendError;

const position = (accuracy, latitude = 12.9) => ({ coords: { latitude, longitude: 77.6, accuracy } });

// a device that answers only when the test tells it to
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  clearWatch.mockReset();
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', Object.create(navigator, {
    geolocation: {
      value: {
        clearWatch,
        watchPosition: (onPosition, onError) => {
          sendPosition = onPosition;
          sendError = onError;
          return 7;
        },
      },
    },
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('accepts the first position that arrives after the wait, however rough', async () => {
  const onFound = vi.fn();
  getCurrentCoords().then(onFound);
  await vi.advanceTimersByTimeAsync(PAST_THE_WAIT);
  expect(onFound).not.toHaveBeenCalled();

  sendPosition(position(3000));
  await vi.advanceTimersByTimeAsync(0);
  expect(onFound).toHaveBeenCalledWith({ lat: 12.9, lng: 77.6, accuracy: 3000 });
  expect(clearWatch).toHaveBeenCalledWith(7);
});

it('still waits for the most accurate position while there is time', async () => {
  const onFound = vi.fn();
  getCurrentCoords().then(onFound);
  sendPosition(position(3000, 12.1));
  sendPosition(position(500, 12.2));
  sendPosition(position(2000, 12.3));
  await vi.advanceTimersByTimeAsync(0);
  expect(onFound).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(PAST_THE_WAIT);
  expect(onFound).toHaveBeenCalledWith({ lat: 12.2, lng: 77.6, accuracy: 500 });
});

it.each([['during', 0], ['after', PAST_THE_WAIT]])('shows a message when location is refused %s the wait', async (_when, delay) => {
  render(
    <AuthProvider>
      <LocationModal isOpen onClose={() => {}} />
    </AuthProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
  await act(() => vi.advanceTimersByTimeAsync(delay));
  expect(screen.getByRole('button', { name: 'Finding your location...' })).toBeDisabled();

  await act(async () => sendError({ code: 1 }));
  expect(screen.getByText(/^Location access is blocked/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Use my current location' })).toBeEnabled();
});
