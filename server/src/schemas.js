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
