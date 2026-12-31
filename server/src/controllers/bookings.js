import { createHash } from 'node:crypto';
import {
  ApiError, getPaymentStatusAfterCancel, getService, getSlotError, getUpdateBlock, normalizeBhk, normalizeQuantity, priceItems,
} from '../catalogue.js';
import { withTransaction } from '../db.js';
import { checkId } from '../middleware/checkId.js';
import { signInError } from '../middleware/requireAuth.js';
import { addAddress, findAddress } from '../queries/addresses.js';
import {
  cancelBooking, findBooking, findRequest, insertBooking, listBookings, lockBooking, rescheduleBooking,
} from '../queries/bookings.js';
import { findUser, lockUser } from '../queries/users.js';

const notFound = () => new ApiError('Booking not found', 404);

// The shared price rules turn a wrong size or quantity into one the service has.
// Nobody should pay for something they didn't choose, so refuse it here instead.
function checkItem({ serviceId, bhk, quantity }) {
  const { name, pricing } = getService(serviceId);
  if (bhk !== normalizeBhk(pricing, bhk)) throw new ApiError(`${name} can't be booked for that size.`, 400);
  if (quantity !== normalizeQuantity(pricing, quantity)) throw new ApiError(`${name} can't be booked in that quantity.`, 400);
}

function checkSlot(scheduledAt) {
  const slotError = getSlotError(scheduledAt);
  if (slotError) throw new ApiError(slotError, 400);
}

export function bookingsController({ pool }) {
  async function list(req, res) {
    const bookings = await listBookings(pool, req.userId, req.valid.query.status);
    if (!bookings.length && !(await findUser(pool, req.userId))) throw signInError(); // the account was deleted
    res.json({ data: bookings });
  }

  async function show(req, res) {
    const booking = await findBooking(pool, req.userId, req.params.id);
    if (!booking) throw notFound();
    res.json({ data: booking });
  }

  // The new address, booking, items and payment are all saved, or none of them are.
  // Sending the same request again returns the first booking.
  async function create(req, res) {
    const { request_id, ...choice } = req.valid.body;
    const request_hash = createHash('sha256').update(JSON.stringify(choice)).digest('hex');

    const { status, booking } = await withTransaction(pool, async (connection) => {
      if (!(await lockUser(connection, req.userId))) throw signInError(); // the account was deleted

      // Before every other check, as the slot may have started or the address gone since the first try.
      // Two tries at once can't both miss it, because the second one waits for the lock.
      const first = await findRequest(connection, req.userId, request_id);
      if (first && first.request_hash !== request_hash) {
        throw new ApiError('A booking was already made from this page. Check My Bookings.', 409);
      }
      if (first) return { status: 200, booking: await findBooking(connection, req.userId, first.id) };

      choice.items.forEach(checkItem);
      checkSlot(choice.scheduled_at);
      const address = choice.custom_address
        ? await addAddress(connection, req.userId, choice.custom_address)
        : await findAddress(connection, req.userId, choice.address_id);
      if (!address) throw new ApiError('Address not found', 404);

      const id = await insertBooking(connection, req.userId, {
        ...choice, request_id, request_hash, address, prices: priceItems(choice.items),
      });
      return { status: 201, booking: await findBooking(connection, req.userId, id) };
    });
    res.status(status).json({ data: booking });
  }

  // Cancels or reschedules
  async function update(req, res) {
    const { id } = req.params;
    const changes = req.valid.body;

    const booking = await withTransaction(pool, async (connection) => {
      // read after locking, so its status can't change before we are done
      if (!(await lockBooking(connection, req.userId, id))) throw notFound();
      const current = await findBooking(connection, req.userId, id);
      const block = getUpdateBlock(current, changes, new Date());
      if (block) throw new ApiError(block, 409);

      if (changes.status) {
        await cancelBooking(connection, req.userId, id, getPaymentStatusAfterCancel(current.payment.status));
      } else {
        checkSlot(changes.scheduled_at);
        await rescheduleBooking(connection, req.userId, id, changes.scheduled_at);
      }
      return findBooking(connection, req.userId, id);
    });
    res.json({ data: booking });
  }

  return { checkId: checkId(notFound), list, show, create, update };
}
