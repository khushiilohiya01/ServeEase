import { getService } from '../catalogue.js';

// Bookings are only ever read or changed with the user's id, so nobody can reach another user's.

const COLUMNS = `b.id, b.status, b.scheduled_at, b.address_snapshot, b.subtotal, b.tax_amount, b.platform_fee,
  b.total_amount, b.notes, b.created_at,
  p.id, p.booking_id, p.provider, p.provider_payment_id, p.amount, p.status, p.created_at, p.paid_at`;

// The shape the pages use: a booking is described by its first service, and a
// cart booking also lists all of them. row.b is the booking and row.p its payment.
function toBooking(row, items) {
  const [first] = items;
  const service = first.service_snapshot;
  const cart_items = items.map(({ service_id, service_snapshot: { name, pricing }, bhk, quantity, price }) =>
    ({ serviceId: service_id, name, pricing, bhk, quantity, price }));
  return {
    ...row.b,
    service_id: first.service_id,
    service: items.length > 1 ? { ...service, name: `${service.name} (+${items.length - 1} more)`, cart_items } : service,
    bhk: first.bhk,
    quantity: first.quantity,
    payment: { ...row.p, currency: 'INR' },
  };
}

// Two queries, however many bookings there are. Only pass a condition written in this file.
async function selectBookings(db, userId, condition = '', values = []) {
  const [rows] = await db.execute({
    sql: `SELECT ${COLUMNS} FROM bookings b JOIN payments p ON p.booking_id = b.id
          WHERE b.user_id = ? ${condition} ORDER BY b.id DESC`,
    nestTables: true, // both tables have an id, status and created_at
  }, [userId, ...values]);
  if (!rows.length) return [];

  // by id, as a booking's status may have changed since the first query
  const ids = rows.map((row) => row.b.id);
  const [items] = await db.execute(
    `SELECT * FROM booking_items WHERE booking_id IN (${ids.map(() => '?').join(', ')}) ORDER BY line_no`, ids
  );
  return rows.map((row) => toBooking(row, items.filter((item) => item.booking_id === row.b.id)));
}

// Newest first
export function listBookings(db, userId, status) {
  return status ? selectBookings(db, userId, 'AND b.status = ?', [status]) : selectBookings(db, userId);
}

export async function findBooking(db, userId, id) {
  const [booking] = await selectBookings(db, userId, 'AND b.id = ?', [id]);
  return booking;
}

// Makes other changes to this booking wait until the transaction ends. Call it first in the
// transaction, then read the booking. Returns false if the user has no such booking.
export async function lockBooking(connection, userId, id) {
  const [rows] = await connection.execute('SELECT id FROM bookings WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
  return rows.length > 0;
}

export async function rescheduleBooking(connection, userId, id, scheduledAt) {
  await connection.execute('UPDATE bookings SET scheduled_at = ? WHERE id = ? AND user_id = ?', [new Date(scheduledAt), id, userId]);
}

// Must run in a transaction that has locked the booking
export async function cancelBooking(connection, userId, id, paymentStatus) {
  await connection.execute("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND user_id = ?", [id, userId]);
  await connection.execute('UPDATE payments SET status = ? WHERE booking_id = ?', [paymentStatus, id]);
}

// The booking made by an earlier try of the same request. The hash shows what that try asked for.
export async function findRequest(connection, userId, requestId) {
  const [[request]] = await connection.execute(
    'SELECT id, request_hash FROM bookings WHERE user_id = ? AND request_id = ?', [userId, requestId]
  );
  return request;
}

// Must run in a transaction, as it saves to three tables. prices comes from priceItems.
export async function insertBooking(connection, userId, booking) {
  const { request_id, request_hash, scheduled_at, address, notes, payment_method, prices } = booking;
  const now = new Date();
  // paying after the visit needs nothing more, so the booking is confirmed at once
  const isPayAfter = payment_method === 'pay_after_service';

  const [{ insertId: id }] = await connection.execute(
    `INSERT INTO bookings (user_id, request_id, request_hash, status, scheduled_at, address_snapshot,
       subtotal, tax_amount, platform_fee, total_amount, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, request_id, request_hash, isPayAfter ? 'confirmed' : 'pending', new Date(scheduled_at), JSON.stringify(address),
      prices.subtotal, prices.tax, prices.platformFee, prices.total, notes, now]
  );

  const items = prices.lines.map(({ serviceId, bhk, quantity, price }, index) =>
    [id, index + 1, serviceId, bhk, quantity, price, JSON.stringify(getService(serviceId))]);
  await connection.execute(
    `INSERT INTO booking_items (booking_id, line_no, service_id, bhk, quantity, price, service_snapshot)
     VALUES ${items.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
    items.flat()
  );

  await connection.execute(
    'INSERT INTO payments (booking_id, provider, amount, status, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, isPayAfter ? 'pay_after_service' : null, prices.total, 'pending', now]
  );
  return id;
}
