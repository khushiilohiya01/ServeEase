// Why a booking can't be paid, or null if it can. The store and checkout page both use this.
export function getPaymentBlock(booking) {
  return ['cancelled', 'completed'].includes(booking.status)
    ? `This booking is ${booking.status}, so it can't be paid.`
    : null;
}
