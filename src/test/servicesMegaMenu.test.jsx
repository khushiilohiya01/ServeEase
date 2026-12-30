import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { ServicesMegaMenu } from '../components/layout/ServicesMegaMenu';
import { SERVICES } from '../data/servicesData';
import { formatCurrency } from '../lib/formatters';

const CurrentPath = () => <p data-testid="path">{useLocation().pathname}</p>;

function openMenu() {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <ServicesMegaMenu isOpen onClose={onClose} />
      <CurrentPath />
    </MemoryRouter>
  );
  return onClose;
}

afterEach(cleanup);

describe('featured cleaning in the services menu', () => {
  it('opens a service that exists', () => {
    const onClose = openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Book Signature Cleaning' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/services/full-home-cleaning');
    expect(SERVICES.some((s) => s.id === 'full-home-cleaning')).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the lowest price from the catalogue', () => {
    const { prices } = SERVICES.find((s) => s.id === 'full-home-cleaning').pricing;
    openMenu();
    expect(screen.getByText(/^Fixed rate from/)).toHaveTextContent(
      `Fixed rate from ${formatCurrency(Math.min(...Object.values(prices)))}`
    );
  });
});
