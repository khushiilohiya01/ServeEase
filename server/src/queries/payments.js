// Every booking has one payment, created with it (see insertBooking). It belongs to whoever booked,
// so every query needs the user id. Changes must run in a transaction that has locked the booking.

// Only payments that were made, the latest first
export async function listPayments(db, userId) {
  const [rows] = await db.execute(
    `SELECT p.id, p.booking_id, p.provider, p.provider_payment_id, p.amount, p.status, p.created_at, p.paid_at
     FROM payments p JOIN bookings b ON b.id = p.booking_id
     WHERE b.user_id = ? AND p.status IN ('succeeded', 'refunded')
     ORDER BY p.paid_at DESC, p.id DESC`,
    [userId]
  );
  return rows.map((payment) => ({ ...payment, currency: 'INR' }));
}

// Null until the customer starts paying online
export async function findOrderId(db, userId, bookingId) {
  const [[row]] = await db.execute(
    `SELECT p.provider_order_id FROM payments p JOIN bookings b ON b.id = p.booking_id
     WHERE b.id = ? AND b.user_id = ?`,
    [bookingId, userId]
  );
  return row.provider_order_id;
}

async function updatePayment(connection, userId, bookingId, changes, values) {
  await connection.execute(
    `UPDATE payments p JOIN bookings b ON b.id = p.booking_id SET ${changes} WHERE b.id = ? AND b.user_id = ?`,
    [...values, bookingId, userId]
  );
}

async function confirmBooking(connection, userId, bookingId) {
  await connection.execute("UPDATE bookings SET status = 'confirmed' WHERE id = ? AND user_id = ?", [bookingId, userId]);
}

export async function saveOrderId(connection, userId, bookingId, orderId) {
  await updatePayment(connection, userId, bookingId, 'p.provider_order_id = ?', [orderId]);
}

// The money was received, so the booking is confirmed too
export async function savePaid(connection, userId, bookingId, paymentId) {
  await updatePayment(connection, userId, bookingId,
    "p.status = 'succeeded', p.provider = 'simulated_card', p.provider_payment_id = ?, p.paid_at = ?", [paymentId, new Date()]);
  await confirmBooking(connection, userId, bookingId);
}

// The visit goes ahead, but the payment stays pending
export async function savePayAfterService(connection, userId, bookingId) {
  await updatePayment(connection, userId, bookingId, "p.provider = 'pay_after_service'", []);
  await confirmBooking(connection, userId, bookingId);
}
