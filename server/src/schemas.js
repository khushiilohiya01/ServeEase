import { z } from 'zod';

// An unknown category, room or sort isn't an error: it finds nothing or keeps the usual order
export const servicesQuery = z.strictObject({
  q: z.string().max(100, 'Please search with 100 characters or fewer').optional(),
  category: z.string().max(40).optional(),
  room: z.string().max(40).optional(),
  sort: z.string().max(40).optional(),
});

// bcrypt ignores anything after this
export const MAX_PASSWORD_BYTES = 72;

const NAME_MESSAGE = 'Full name must be 2 to 100 characters';
const EMAIL_MESSAGE = 'Please enter a valid email address';
const PASSWORD_MESSAGE = 'Password must be at least 8 characters long';
const PHONE_MESSAGE = 'Phone number must be 20 characters or fewer';

const fullName = z.string(NAME_MESSAGE).trim().min(2, NAME_MESSAGE).max(100, NAME_MESSAGE);
const email = z.string(EMAIL_MESSAGE).trim().toLowerCase().max(254, EMAIL_MESSAGE).email(EMAIL_MESSAGE);
const phone = z.string(PHONE_MESSAGE).trim().max(20, PHONE_MESSAGE);

export const registerBody = z.strictObject({
  full_name: fullName,
  email,
  password: z.string(PASSWORD_MESSAGE)
    .min(8, PASSWORD_MESSAGE)
    .refine((text) => Buffer.byteLength(text) <= MAX_PASSWORD_BYTES, 'Password is too long. Please use a shorter one.'),
  phone: phone.default(''),
});

// The password rules aren't checked here, as the answer would say something about the real one
export const loginBody = z.strictObject({
  email,
  password: z.string('Please enter your password').min(1, 'Please enter your password'),
});

export const profileBody = z
  .strictObject({ full_name: fullName.optional(), phone: phone.optional() })
  .refine((body) => Object.keys(body).length > 0, 'Please send a name or phone number to change');

// name is how the message calls the field, and max is the size of its column
function addressText(name, max) {
  const message = `Please enter the ${name}`;
  return z.string(message).trim().min(1, message).max(max, `The ${name} must be ${max} characters or fewer`);
}

const LINE2_MESSAGE = 'The second address line must be 255 characters or fewer';
const PIN_MESSAGE = 'Please enter a 6-digit PIN code';

const addressFields = {
  label: addressText('address label', 50),
  line1: addressText('street address', 255),
  line2: z.string(LINE2_MESSAGE).trim().max(255, LINE2_MESSAGE),
  city: addressText('city', 100),
  state: addressText('state', 100),
  postal_code: z.string(PIN_MESSAGE).trim().regex(/^\d{6}$/, PIN_MESSAGE),
  country: addressText('country', 50),
};

export const addressBody = z.strictObject({
  ...addressFields,
  // the cart's form doesn't ask for these
  line2: addressFields.line2.default(''),
  country: addressFields.country.default('India'),
  is_default: z.boolean('is_default must be true or false').default(false),
});

export const addressChanges = z
  .strictObject({
    ...addressFields,
    // a default is only ever replaced by choosing another one
    is_default: z.literal(true, 'To change the default, choose another address as the default'),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Please send something to change',
    when: ({ issues }) => issues.length === 0, // an unknown field already has its own message
  });

export const bookingsQuery = z.strictObject({
  status: z.enum(['pending', 'confirmed', 'completed', 'cancelled'], 'Unknown booking status').optional(),
});

const SERVICE_MESSAGE = 'Please choose a service to book';
const SIZE_MESSAGE = 'Please choose a size';
const QUANTITY_MESSAGE = 'Quantity must be a whole number from 1 to 10,000';
const CART_MESSAGE = 'Please book 1 to 30 services at a time';
const ADDRESS_MESSAGE = 'Please choose a service address';
const TIME_MESSAGE = 'Please choose a valid date and time.';
const NOTES_MESSAGE = 'Notes must be 1,000 characters or fewer';

const serviceId = z.string(SERVICE_MESSAGE).min(1, SERVICE_MESSAGE).max(40, SERVICE_MESSAGE);
const bhk = z.string(SIZE_MESSAGE).max(10, SIZE_MESSAGE).nullable(); // null for services without sizes
const quantity = z.int(QUANTITY_MESSAGE).min(1, QUANTITY_MESSAGE).max(10_000, QUANTITY_MESSAGE);

// Whether the service has this size, and the slot and address can be used, is checked while
// booking. A repeated request must still get its first booking after those have changed.
export const bookingBody = z
  .strictObject({
    request_id: z.uuid('request_id must be a UUID'),
    service_id: serviceId.optional(),
    bhk: bhk.optional(),
    quantity: quantity.optional(),
    cart_items: z.array(z.strictObject({ serviceId, bhk, quantity }), CART_MESSAGE).min(1, CART_MESSAGE).max(30, CART_MESSAGE).optional(),
    address_id: z.int(ADDRESS_MESSAGE).positive(ADDRESS_MESSAGE).optional(),
    custom_address: addressBody.optional(),
    scheduled_at: z.string(TIME_MESSAGE),
    notes: z.string(NOTES_MESSAGE).trim().max(1000, NOTES_MESSAGE).default(''),
    payment_method: z.enum(['online', 'pay_after_service'], 'Please choose how to pay'),
  })
  .refine((body) => (body.service_id === undefined) !== (body.cart_items === undefined), {
    path: ['service_id'], message: SERVICE_MESSAGE,
  })
  .refine((body) => [body.bhk, body.quantity].every((value) => (value === undefined) === (body.service_id === undefined)), {
    path: ['quantity'], message: 'Please send a size and quantity with service_id, or inside cart_items',
  })
  .refine((body) => (body.address_id === undefined) !== (body.custom_address === undefined), {
    path: ['address_id'], message: ADDRESS_MESSAGE,
  })
  // one service or many, the rest of the code only sees a list
  .transform(({ service_id, bhk, quantity, cart_items, ...rest }) => ({
    ...rest,
    items: cart_items ?? [{ serviceId: service_id, bhk, quantity }],
  }));

export const bookingChanges = z
  .strictObject({
    status: z.literal('cancelled', 'A booking can only be cancelled or rescheduled'),
    scheduled_at: z.string(TIME_MESSAGE),
  })
  .partial()
  .refine((body) => Object.keys(body).length === 1, {
    message: 'Please send either status or scheduled_at',
    when: ({ issues }) => issues.length === 0, // an unknown field already has its own message
  });

const BOOKING_MESSAGE = 'Please choose a booking to pay for';
const ORDER_MESSAGE = 'Please send the order_id from checkout-session';

// The server decides the amount, provider and payment id, so sending one is an error
export const paymentBody = z.strictObject({
  booking_id: z.int(BOOKING_MESSAGE).positive(BOOKING_MESSAGE),
});

export const confirmPaymentBody = paymentBody.extend({
  order_id: z.string(ORDER_MESSAGE).min(1, ORDER_MESSAGE).max(60, ORDER_MESSAGE),
});
