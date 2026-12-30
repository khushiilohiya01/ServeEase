// Why a booking can't be paid, or null if it can. The store and checkout page both use this.
export function getPaymentBlock(booking) {
  return ['cancelled', 'completed'].includes(booking.status)
    ? `This booking is ${booking.status}, so it can't be paid.`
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
