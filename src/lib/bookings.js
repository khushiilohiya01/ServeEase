export function hasStarted(booking, now) {
  return new Date(booking.scheduled_at) <= now;
}

// Why a confirmed booking can't be cancelled or rescheduled, or null if it can.
// The store and booking page both use this.
export function getChangeBlock(booking, now) {
  return booking.status === 'confirmed' && hasStarted(booking, now)
    ? "This visit's slot has already started, so it can't be cancelled or rescheduled."
    : null;
}
