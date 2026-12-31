import { hasStarted } from './bookings.js';

// Why a booking can't be paid or confirmed, or null if it can. The store and pages both use this.
export function getPaymentBlock(booking, now) {
  if (['cancelled', 'completed'].includes(booking.status)) {
    return `This booking is ${booking.status}, so it can't be paid.`;
  }
  return booking.status === 'pending' && hasStarted(booking, now)
    ? "This booking's slot has already started. Reschedule it to a later one first."
    : null;
}

// Quote services cost nothing until the visit, so there is nothing to pay online.
export function canPayOnline(total) {
  return total > 0;
}

const AMOUNT_LABELS = {
  succeeded: 'Total Paid',
  refunded: 'Refunded (simulated)',
  cancelled: 'Not charged',
};

// what to call a booking's total, depending on whether it has been paid
export function getAmountLabel(payment) {
  return AMOUNT_LABELS[payment?.status] ?? 'Amount due';
}
