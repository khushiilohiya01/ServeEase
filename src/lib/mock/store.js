import { SERVICES, getServiceNumericPrice, normalizeBhk, normalizeQuantity } from '../../data/servicesData';
import { priceBreakdown } from '../pricing';
import { getChangeBlock } from '../bookings';
import { canPayOnline, getPaymentBlock } from '../payments';
import { ApiError } from '../apiError';
import { getAuthToken, setAuthToken } from '../authToken';
import { SEED_USERS, SEED_ADDRESSES, SEED_BOOKINGS } from './seed';

const KEYS = {
  users: 'serveease_mock_users',
  addresses: 'serveease_mock_addresses',
  bookings: 'serveease_mock_bookings',
  sessionUserId: 'serveease_mock_session_user_id',
};

function load(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : structuredClone(fallback);
  } catch {
    return structuredClone(fallback);
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

// seeded bookings use ids like 'SE-26K701', new ones are numeric
const sameId = (a, b) => String(a) === String(b);
const now = () => new Date().toISOString();

// the API never hands out passwords
function toPublicUser(user) {
  const publicUser = { ...user };
  delete publicUser.password;
  return publicUser;
}

function matchesQuery(service, query) {
  const fields = [service.name, service.description, service.category, ...service.symptoms, ...service.includes]
    .map((text) => text.toLowerCase());
  if (fields.some((text) => text.includes(query))) return true;
  // "ac not cooling" should still match a symptom written as "not cooling"
  if (service.symptoms.some((symptom) => query.includes(symptom.toLowerCase()))) return true;
  return query.split(' ').every((token) => fields.some((text) => text.includes(token)));
}

const SORTERS = {
  price_asc: (a, b) => getServiceNumericPrice(a) - getServiceNumericPrice(b),
  price_desc: (a, b) => getServiceNumericPrice(b) - getServiceNumericPrice(a),
  popular: (a, b) => Number(b.popular) - Number(a.popular),
  duration_asc: (a, b) => a.durationMins - b.durationMins,
};

// Status changes a customer may ask for, which is only cancelling.
// Bookings are confirmed by the payment methods below.
const STATUS_CHANGES = {
  pending: ['cancelled'],
  confirmed: ['cancelled'],
};

const RESCHEDULABLE = ['pending', 'confirmed'];

function checkNewTime(value) {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value) ?? [];
  const time = new Date(value);
  // Date turns 31 February into 3 March, so check that the day exists
  const isRealDay = day && new Date(Date.UTC(year, month - 1, day)).getUTCDate() === Number(day);
  if (!isRealDay || Number.isNaN(time.getTime())) throw new ApiError('Please choose a valid date and time.', 400);
  if (time <= new Date()) throw new ApiError('That time has already passed. Please choose a later one.', 400);
}

// every booking has a payment, which stays pending until money is received
function pendingPayment(booking) {
  return {
    id: booking.id,
    booking_id: booking.id,
    provider: null,
    amount: booking.total_amount,
    currency: 'INR',
    status: 'pending',
    created_at: booking.created_at,
    updated_at: booking.created_at,
  };
}

// Cancelling gives back money that was paid. The refund is simulated.
function cancelPayment(payment) {
  const status = { succeeded: 'refunded', pending: 'cancelled' }[payment.status];
  return status ? { ...payment, status, updated_at: now() } : payment;
}

// bookings saved by older versions could have no payment, or a cancelled booking still marked as paid
function repairSavedBooking(booking) {
  const payment = booking.payment ?? pendingPayment(booking);
  return { ...booking, payment: booking.status === 'cancelled' ? cancelPayment(payment) : payment };
}

// Everyone with addresses has exactly one default. If it's missing, their oldest address becomes it.
function withOneDefault(addresses) {
  const defaults = {};
  for (const a of addresses) if (a.is_default) defaults[a.user_id] ??= a;
  for (const a of addresses) defaults[a.user_id] ??= a;
  return addresses.map((a) => ({ ...a, is_default: defaults[a.user_id] === a }));
}

export class MockStore {
  constructor() {
    this.users = load(KEYS.users, SEED_USERS);
    this.addresses = withOneDefault(load(KEYS.addresses, SEED_ADDRESSES));
    this.bookings = load(KEYS.bookings, SEED_BOOKINGS).map(repairSavedBooking);

    const sessionUserId = localStorage.getItem(KEYS.sessionUserId);
    this.user = getAuthToken() && sessionUserId
      ? this.users.find((u) => sameId(u.id, sessionUserId)) || null
      : null;
  }

  requireUser() {
    if (!this.user) throw new ApiError('Please sign in to continue', 401);
    return this.user;
  }

  // auth

  currentUser() {
    return toPublicUser(this.requireUser());
  }

  // name and phone are the only fields a customer can change
  updateProfile({ full_name, phone }) {
    const user = this.requireUser();
    if (full_name !== undefined) {
      const name = String(full_name ?? '').trim();
      if (!name) throw new ApiError('Please enter your full name', 400);
      user.full_name = name;
    }
    if (phone !== undefined) user.phone = String(phone ?? '').trim();
    save(KEYS.users, this.users);
    return toPublicUser(user);
  }

  login({ email, password }) {
    if (!email || !password) throw new ApiError('Email and password are required', 400);
    const user = this.users.find((u) => u.email === String(email).toLowerCase().trim());
    // one message for both, so it doesn't reveal which emails have accounts
    if (user?.password !== password) throw new ApiError('Incorrect email or password', 401);

    const token = `token_${user.id}_${Date.now()}`;
    this.user = user;
    setAuthToken(token);
    localStorage.setItem(KEYS.sessionUserId, String(user.id));
    return { token, user: toPublicUser(user) };
  }

  register({ full_name, email, password, phone }) {
    if (!email || !full_name || !password) {
      throw new ApiError('Full name, email, and password are required to register', 400);
    }
    const cleanEmail = String(email).toLowerCase().trim();
    if (this.users.some((u) => u.email === cleanEmail)) {
      throw new ApiError('An account with this email already exists. Please sign in.', 400);
    }

    const user = {
      id: Date.now(),
      full_name: String(full_name).trim(),
      email: cleanEmail,
      password,
      phone: phone || '',
      status: 'active',
      created_at: now(),
    };
    this.users.push(user);
    save(KEYS.users, this.users);
    return toPublicUser(user);
  }

  logout() {
    this.user = null;
    setAuthToken(null);
    localStorage.removeItem(KEYS.sessionUserId);
    return null;
  }

  // services

  listServices({ q, category, room, sort } = {}) {
    let list = [...SERVICES];
    if (category && category !== 'all') list = list.filter((s) => s.category === category);
    if (room && room !== 'all') list = list.filter((s) => s.rooms.includes(room));

    const query = q?.trim().toLowerCase().replace(/\s+/g, ' ');
    if (query) list = list.filter((s) => matchesQuery(s, query));

    if (SORTERS[sort]) list.sort(SORTERS[sort]);
    return list;
  }

  getService(id) {
    const service = SERVICES.find((s) => s.id === id);
    if (!service) throw new ApiError('Service not found', 404);
    return service;
  }

  // addresses

  listAddresses() {
    const user = this.requireUser();
    return this.addresses.filter((a) => a.user_id === user.id);
  }

  clearDefaultAddress(userId) {
    this.addresses = this.addresses.map((a) => (a.user_id === userId ? { ...a, is_default: false } : a));
  }

  addAddress(fields) {
    const user = this.requireUser();
    const address = {
      ...fields,
      id: Date.now(),
      user_id: user.id,
      // the first address is always the default
      is_default: this.listAddresses().length === 0 || Boolean(fields.is_default),
      created_at: now(),
    };
    if (address.is_default) this.clearDefaultAddress(user.id);
    this.addresses.push(address);
    save(KEYS.addresses, this.addresses);
    return address;
  }

  updateAddress(id, patch) {
    const user = this.requireUser();
    const index = this.addresses.findIndex((a) => sameId(a.id, id) && a.user_id === user.id);
    if (index === -1) throw new ApiError('Address not found', 404);
    if (patch.is_default) this.clearDefaultAddress(user.id);
    this.addresses[index] = { ...this.addresses[index], ...patch };
    this.addresses = withOneDefault(this.addresses);
    save(KEYS.addresses, this.addresses);
    return this.addresses[index];
  }

  deleteAddress(id) {
    const user = this.requireUser();
    this.addresses = withOneDefault(this.addresses.filter((a) => !(sameId(a.id, id) && a.user_id === user.id)));
    save(KEYS.addresses, this.addresses);
    return null;
  }

  // bookings

  createBooking({ service_id, bhk, quantity, address_id, scheduled_at, notes, custom_address, cart_items, payment_method }) {
    const user = this.requireUser();
    const serviceId = service_id ?? cart_items?.[0]?.serviceId;
    if (!serviceId) throw new ApiError('No service selected', 400);
    const service = this.getService(serviceId);
    // before the address, so a refused booking doesn't save a new one
    checkNewTime(scheduled_at);

    let address = this.addresses.find((a) => sameId(a.id, address_id) && a.user_id === user.id);
    if (!address && custom_address?.line1) address = this.addAddress(custom_address);
    if (!address) throw new ApiError('Please choose a service address', 400);

    // price comes from the catalogue, never from what the client sends
    const lines = (cart_items?.length ? cart_items : [{ serviceId, bhk, quantity }]).map((item) => {
      const itemService = this.getService(item.serviceId);
      const itemBhk = normalizeBhk(itemService.pricing, item.bhk);
      const itemQuantity = normalizeQuantity(itemService.pricing, item.quantity);
      return {
        serviceId: itemService.id,
        name: itemService.name,
        pricing: itemService.pricing,
        bhk: itemBhk,
        quantity: itemQuantity,
        price: getServiceNumericPrice(itemService, itemBhk, itemQuantity),
      };
    });
    const itemsSubtotal = lines.reduce((sum, item) => sum + item.price, 0);
    const { subtotal, tax, platformFee, total } = priceBreakdown(itemsSubtotal);

    const booking = {
      id: Date.now(),
      user_id: user.id,
      service_id: service.id,
      service: lines.length > 1
        ? { ...service, name: `${lines[0].name} (+${lines.length - 1} more)`, cart_items: lines }
        : service,
      // for a cart, these describe its first service
      bhk: lines[0].bhk,
      quantity: lines[0].quantity,
      address_id: address.id,
      address_snapshot: { ...address },
      scheduled_at,
      status: 'pending',
      subtotal,
      discount_amount: 0,
      tax_amount: tax,
      platform_fee: platformFee,
      total_amount: total,
      notes: notes || '',
      created_at: now(),
      updated_at: now(),
    };
    booking.payment = pendingPayment(booking);
    this.bookings.unshift(booking);
    if (payment_method === 'pay_after_service') return this.confirmPayAfterService(booking.id);
    save(KEYS.bookings, this.bookings);
    return booking;
  }

  listBookings(status) {
    const user = this.requireUser();
    const mine = this.bookings.filter((b) => b.user_id === user.id);
    return status && status !== 'all' ? mine.filter((b) => b.status === status) : mine;
  }

  getBooking(id) {
    const user = this.requireUser();
    const booking = this.bookings.find((b) => sameId(b.id, id) && b.user_id === user.id);
    if (!booking) throw new ApiError('Booking not found', 404);
    return booking;
  }

  updateBooking(id, { status, scheduled_at, notes }) {
    const booking = this.getBooking(id);
    const isStatusChange = status && status !== booking.status;
    const isReschedule = scheduled_at !== undefined;

    // check everything first, so a rejected request changes nothing
    if (isStatusChange && !STATUS_CHANGES[booking.status]?.includes(status)) {
      throw new ApiError(`A ${booking.status} booking can't be changed to ${status}.`, 409);
    }
    if (isReschedule && !RESCHEDULABLE.includes(booking.status)) {
      throw new ApiError(`This booking is ${booking.status}, so it can't be rescheduled.`, 409);
    }
    const block = (isStatusChange || isReschedule) && getChangeBlock(booking, new Date());
    if (block) throw new ApiError(block, 409);
    if (isReschedule) checkNewTime(scheduled_at);

    if (isStatusChange) {
      booking.status = status;
      if (status === 'cancelled') booking.payment = cancelPayment(booking.payment);
    }
    if (isReschedule) booking.scheduled_at = scheduled_at;
    if (typeof notes === 'string') booking.notes = notes;
    booking.updated_at = now();
    save(KEYS.bookings, this.bookings);
    return booking;
  }

  // payments

  getPayableBooking(id) {
    const booking = this.getBooking(id);
    const block = getPaymentBlock(booking, new Date());
    if (block) throw new ApiError(block, 409);
    return booking;
  }

  requireOnlineTotal(booking) {
    if (!canPayOnline(booking.total_amount)) {
      throw new ApiError('There is nothing to pay online for this booking.', 409);
    }
  }

  createCheckoutSession(bookingId, paymentMethod = 'card') {
    const booking = this.getPayableBooking(bookingId);
    if (booking.payment.status === 'succeeded') throw new ApiError('This booking is already paid.', 409);
    this.requireOnlineTotal(booking);
    return {
      session_id: `cs_test_${Date.now()}`,
      booking_id: booking.id,
      amount: booking.total_amount,
      currency: 'INR',
      provider: 'online_payment',
      client_secret: `pi_test_${Date.now()}_secret_${Math.random().toString(36).substring(7)}`,
      payment_method: paymentMethod,
    };
  }

  // the visit goes ahead, but nothing has been paid yet
  confirmPayAfterService(bookingId) {
    const booking = this.getPayableBooking(bookingId);
    if (booking.payment.status === 'pending') {
      booking.payment = { ...booking.payment, provider: 'pay_after_service', updated_at: now() };
      booking.status = 'confirmed';
      booking.updated_at = now();
    }
    save(KEYS.bookings, this.bookings);
    return booking;
  }

  confirmPayment(bookingId, { provider, order_id, payment_id } = {}) {
    const booking = this.getPayableBooking(bookingId);
    // paying again returns the first payment
    if (booking.payment.status === 'succeeded') return { booking, payment: booking.payment };
    this.requireOnlineTotal(booking);

    const payment = {
      ...booking.payment,
      provider: provider || 'online_payment',
      provider_order_id: order_id || `ord_${Date.now()}`,
      provider_payment_id: payment_id || `pay_${Date.now()}`,
      amount: booking.total_amount,
      status: 'succeeded',
      paid_at: now(),
      updated_at: now(),
    };
    booking.payment = payment;
    booking.status = 'confirmed';
    booking.updated_at = now();
    save(KEYS.bookings, this.bookings);
    return { booking, payment };
  }

  // payments live on their booking, so they can't drift out of sync;
  // only payments that really happened are listed
  listPayments() {
    return this.listBookings().map((b) => b.payment).filter((p) => ['succeeded', 'refunded'].includes(p.status));
  }

  getPayment(id) {
    const payment = this.listPayments().find((p) => sameId(p.id, id));
    if (!payment) throw new ApiError('Payment not found', 404);
    return payment;
  }
}
