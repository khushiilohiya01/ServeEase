import { it, expect, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AuthProvider } from '../context/AuthContext';
import { LocationModal } from '../components/location/LocationModal';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it('says when a pincode is not covered, without asking for an email', async () => {
  render(
    <AuthProvider>
      <LocationModal isOpen onClose={() => {}} />
    </AuthProvider>
  );
  const search = await screen.findByPlaceholderText(/6-digit pincode/i);

  fireEvent.change(search, { target: { value: '999999' } });
  expect(screen.getByText('Area not covered yet')).toBeInTheDocument();
  expect(screen.queryByPlaceholderText(/email/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /notify/i })).not.toBeInTheDocument();

  fireEvent.change(search, { target: { value: '560034' } });
  expect(screen.getByRole('button', { name: /Koramangala/ })).toBeInTheDocument();
  expect(screen.queryByText('Area not covered yet')).not.toBeInTheDocument();
});
