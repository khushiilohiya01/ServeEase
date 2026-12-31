// A customer with two addresses and three bookings, to try the app with
import { createHash, randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { addDays, getService, priceItems, slotToISO, toDateKey } from '../src/catalogue.js';
import { withTransaction } from '../src/db.js';

// The same login as in the browser demo. The password is public, so this is only for a local database.
export const DEMO_USER = {
  full_name: 'Rahul Sharma', email: 'rahul.sharma@example.com', password: 'demopassword', phone: '+91 98765 43210',
};

const HOME = {
  label: 'Home', line1: 'Flat 402, Green Glen Layout, Bellandur', line2: 'Near Outer Ring Road',
  city: 'Bengaluru', state: 'Karnataka', postal_code: '560103', country: 'India', is_default: true,
};
const OFFICE = {
  label: 'Office', line1: 'Tower B, Global Tech Park, Whitefield', line2: '3rd Floor',
  city: 'Bengaluru', state: 'Karnataka', postal_code: '560066', country: 'India', is_default: false,
};

// bookedDay and visitDay count from today. The oldest booking comes first, as in real use.
const BOOKINGS = [
  {
    bookedDay: -9, visitDay: -7, slot: '02:00 PM - 04:00 PM', status: 'completed', isPaid: true,
    items: [{ serviceId: 'tap-leaking', bhk: null, quantity: 1 }], notes: 'Kitchen sink tap is leaking.',
  },
  {
    bookedDay: -2, visitDay: 3, slot: '10:00 AM - 12:00 PM', status: 'confirmed', isPaid: true,
    items: [{ serviceId: 'full-home-cleaning', bhk: '2BHK', quantity: 1 }], notes: 'Please ring bell 402 on arrival.',
  },
  {
    bookedDay: -1, visitDay: 6, slot: '02:00 PM - 04:00 PM', status: 'confirmed', isPaid: false,
    items: [{ serviceId: 'sofa-cleaning', bhk: null, quantity: 5 }, { serviceId: 'carpet-cleaning', bhk: null, quantity: 40 }], notes: '',
  },
];

async function insert(connection, table, row) {
  const [result] = await connection.query('INSERT INTO ?? SET ?', [table, row]);
  return result.insertId;
}

async function insertDemoBooking(connection, userId, address, booking, now) {
  const { lines, subtotal, tax, platformFee, total } = priceItems(booking.items);
  const bookedAt = addDays(now, booking.bookedDay);
  const requestId = randomUUID(); // only needed because the column is

  const bookingId = await insert(connection, 'bookings', {
    user_id: userId, request_id: requestId, request_hash: createHash('sha256').update(requestId).digest('hex'),
    status: booking.status, scheduled_at: new Date(slotToISO(toDateKey(addDays(now, booking.visitDay)), booking.slot)),
    address_snapshot: JSON.stringify(address), subtotal, tax_amount: tax, platform_fee: platformFee, total_amount: total,
    notes: booking.notes, created_at: bookedAt,
  });
  for (const [index, { serviceId, bhk, quantity, price }] of lines.entries()) {
    await insert(connection, 'booking_items', {
      booking_id: bookingId, line_no: index + 1, service_id: serviceId, bhk, quantity, price,
      service_snapshot: JSON.stringify(getService(serviceId)),
    });
  }
  await insert(connection, 'payments', {
    booking_id: bookingId, amount: total, created_at: bookedAt,
    ...(booking.isPaid
      ? {
        provider: 'simulated_card', status: 'succeeded', paid_at: new Date(bookedAt.getTime() + 2 * 60 * 1000),
        provider_order_id: `ord_${randomUUID()}`, provider_payment_id: `pay_${randomUUID()}`,
      }
      : { provider: 'pay_after_service', status: 'pending' }),
  });
}

// Adds everything or nothing, and never changes or deletes a row. Returns false if the demo email is already used.
export async function addDemoData(pool, now = new Date()) {
  const { password, ...user } = DEMO_USER;
  const password_hash = await bcrypt.hash(password, 12);

  return withTransaction(pool, async (connection) => {
    const [existing] = await connection.query('SELECT id FROM users WHERE email = ?', [user.email]);
    if (existing.length) return false;

    const created_at = addDays(now, -30);
    const userId = await insert(connection, 'users', { ...user, password_hash, created_at });
    const homeId = await insert(connection, 'addresses', { ...HOME, user_id: userId, created_at });
    await insert(connection, 'addresses', { ...OFFICE, user_id: userId, created_at });

    const home = { id: homeId, ...HOME, created_at };
    for (const booking of BOOKINGS) await insertDemoBooking(connection, userId, home, booking, now);
    return true;
  });
}
