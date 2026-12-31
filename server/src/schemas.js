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
