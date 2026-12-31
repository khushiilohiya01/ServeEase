import { randomUUID } from 'node:crypto';
import { ApiError, canPayOnline, getPaymentBlock } from '../catalogue.js';
import { withTransaction } from '../db.js';
import { signInError } from '../middleware/requireAuth.js';
import { findBooking, lockBooking } from '../queries/bookings.js';
import { findOrderId, listPayments, saveOrderId, savePaid, savePayAfterService } from '../queries/payments.js';
import { findUser } from '../queries/users.js';

const isPaid = (booking) => booking.payment.status === 'succeeded';

function checkOnlineTotal(booking) {
  if (!canPayOnline(booking.total_amount)) throw new ApiError('There is nothing to pay online for this booking.', 409);
}

// No money moves. The server plays the part of a payment provider and creates its order and payment ids.
export function paymentsController({ pool }) {
  async function list(req, res) {
    const payments = await listPayments(pool, req.userId);
    if (!payments.length && !(await findUser(pool, req.userId))) throw signInError(); // the account was deleted
    res.json({ data: payments });
  }

  // Runs work(connection, booking) in a transaction, if this booking can still be paid. It is read
  // after locking, so paying twice or cancelling at the same moment waits and then sees the result.
  function withPayableBooking(req, work) {
    const { booking_id } = req.valid.body;
    return withTransaction(pool, async (connection) => {
      if (!(await lockBooking(connection, req.userId, booking_id))) throw new ApiError('Booking not found', 404);
      const booking = await findBooking(connection, req.userId, booking_id);
      const block = getPaymentBlock(booking, new Date());
      if (block) throw new ApiError(block, 409);
      return work(connection, booking);
    });
  }

  // Asking again for the same unpaid booking gives the same order
  async function startCheckout(req, res) {
    const session = await withPayableBooking(req, async (connection, booking) => {
      if (isPaid(booking)) throw new ApiError('This booking is already paid.', 409);
      checkOnlineTotal(booking);

      let order_id = await findOrderId(connection, req.userId, booking.id);
      if (!order_id) {
        order_id = `ord_${randomUUID()}`;
        await saveOrderId(connection, req.userId, booking.id, order_id);
      }
      return { booking_id: booking.id, order_id, amount: booking.total_amount, currency: 'INR' };
    });
    res.json({ data: session });
  }

  // Paying again returns the first payment
  async function confirm(req, res) {
    const booking = await withPayableBooking(req, async (connection, current) => {
      checkOnlineTotal(current);
      if (req.valid.body.order_id !== await findOrderId(connection, req.userId, current.id)) {
        throw new ApiError("This payment doesn't match your booking. Please try again.", 409);
      }
      if (isPaid(current)) return current;
      await savePaid(connection, req.userId, current.id, `pay_${randomUUID()}`);
      return findBooking(connection, req.userId, current.id);
    });
    res.json({ data: { booking, payment: booking.payment } });
  }

  async function payAfterService(req, res) {
    const booking = await withPayableBooking(req, async (connection, current) => {
      if (isPaid(current)) return current;
      await savePayAfterService(connection, req.userId, current.id);
      return findBooking(connection, req.userId, current.id);
    });
    res.json({ data: booking });
  }

  return { list, startCheckout, confirm, payAfterService };
}
