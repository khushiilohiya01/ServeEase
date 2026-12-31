export function hasStarted(booking, now) {
  return new Date(booking.scheduled_at) <= now;
}

// Why a confirmed booking can't be cancelled or rescheduled, or null if it can.
export function getChangeBlock(booking, now) {
  return booking.status === 'confirmed' && hasStarted(booking, now)
    ? "This visit's slot has already started, so it can't be cancelled or rescheduled."
    : null;
}

const CHANGEABLE = ['pending', 'confirmed'];

// Why the change a customer asks for is refused, or null if it can be made. They can only
// cancel or reschedule, as a booking is confirmed by choosing how to pay.
export function getUpdateBlock(booking, { status, scheduled_at }, now) {
  const isChangeable = CHANGEABLE.includes(booking.status);
  const isStatusChange = Boolean(status) && status !== booking.status;
  const isReschedule = scheduled_at !== undefined;

  if (isStatusChange && !(isChangeable && status === 'cancelled')) {
    return `A ${booking.status} booking can't be changed to ${status}.`;
  }
  if (isReschedule && !isChangeable) return `This booking is ${booking.status}, so it can't be rescheduled.`;
  return isStatusChange || isReschedule ? getChangeBlock(booking, now) : null;
}

// What cancelling a booking does to its payment. Money that was paid is given back.
export function getPaymentStatusAfterCancel(status) {
  return { succeeded: 'refunded', pending: 'cancelled' }[status] ?? status;
}
