import { SERVICES } from '../../data/servicesData';
import { addDays, slotToISO, toDateKey } from '../dates';

const findService = (id) => SERVICES.find((s) => s.id === id);

export const SEED_USERS = [
  {
    id: 1,
    full_name: 'Rahul Sharma',
    email: 'rahul.sharma@example.com',
    password: 'demopassword',
    phone: '+91 98765 43210',
    status: 'active',
    created_at: '2026-01-15T10:00:00Z',
  },
  {
    id: 2,
    full_name: 'Alex Rivera',
    email: 'alex.rivera@example.com',
    password: 'demo1234',
    phone: '+91 98765 43211',
    status: 'active',
    created_at: '2026-01-15T10:00:00Z',
  },
];

export const SEED_ADDRESSES = [
  {
    id: 1,
    user_id: 1,
    label: 'Home',
    line1: 'Flat 402, Green Glen Layout, Bellandur',
    line2: 'Near Outer Ring Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560103',
    country: 'India',
    latitude: 12.9279,
    longitude: 77.6771,
    is_default: true,
    created_at: '2026-01-15T10:00:00Z',
  },
  {
    id: 2,
    user_id: 1,
    label: 'Office',
    line1: 'Tower B, Global Tech Park, Whitefield',
    line2: '3rd Floor',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560066',
    country: 'India',
    latitude: 12.9698,
    longitude: 77.75,
    is_default: false,
    created_at: '2026-02-01T14:15:00Z',
  },
];

// dated from today, so a new visitor starts with a visit still to come
const today = new Date();
const visitAt = slotToISO(toDateKey(addDays(today, 3)), '10:00 AM - 12:00 PM');
const bookedAt = addDays(today, -2);
const paidAt = new Date(bookedAt.getTime() + 2 * 60 * 1000).toISOString();

export const SEED_BOOKINGS = [
  {
    id: 'SE-26K701',
    user_id: 1,
    service_id: 'full-home-cleaning',
    service: findService('full-home-cleaning'),
    bhk: '2BHK',
    quantity: 1,
    address_id: 1,
    address_snapshot: SEED_ADDRESSES[0],
    scheduled_at: visitAt,
    status: 'confirmed',
    subtotal: 3999,
    discount_amount: 0,
    tax_amount: 200,
    platform_fee: 49,
    total_amount: 4248,
    notes: 'Please ring bell 402 on arrival.',
    created_at: bookedAt.toISOString(),
    updated_at: paidAt,
    payment: {
      id: 501,
      booking_id: 'SE-26K701',
      provider: 'upi_online_pay',
      provider_order_id: 'ord_98234',
      provider_payment_id: 'pay_8374291',
      amount: 4248,
      currency: 'INR',
      status: 'succeeded',
      created_at: paidAt,
    },
  },
  {
    id: 'SE-26K702',
    user_id: 1,
    service_id: 'tap-leaking',
    service: findService('tap-leaking'),
    address_id: 1,
    address_snapshot: SEED_ADDRESSES[0],
    scheduled_at: '2026-09-24T08:30:00Z',
    status: 'completed',
    subtotal: 129,
    discount_amount: 0,
    tax_amount: 6,
    platform_fee: 49,
    total_amount: 184,
    notes: 'Kitchen sink tap is leaking.',
    created_at: '2026-09-22T11:20:00Z',
    updated_at: '2026-09-24T10:15:00Z',
    payment: {
      id: 502,
      booking_id: 'SE-26K702',
      provider: 'upi_online_pay',
      provider_order_id: 'ord_77192',
      provider_payment_id: 'pay_6628190',
      amount: 184,
      currency: 'INR',
      status: 'succeeded',
      created_at: '2026-09-22T11:25:00Z',
    },
  },
];
