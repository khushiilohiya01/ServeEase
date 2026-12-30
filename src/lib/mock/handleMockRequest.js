import { ApiError } from '../apiError';
import { MockStore } from './store';

const store = new MockStore();

// [method, path pattern, handler]; every response is shaped { data }
const ROUTES = [
  ['GET', /^\/auth\/me$/, () => store.currentUser()],
  ['PATCH', /^\/auth\/me$/, ({ body }) => store.updateProfile(body)],
  ['POST', /^\/auth\/login$/, ({ body }) => store.login(body)],
  ['POST', /^\/auth\/register$/, ({ body }) => store.register(body)],
  ['POST', /^\/auth\/logout$/, () => store.logout()],

  ['GET', /^\/services$/, ({ query }) => store.listServices({
    q: query.get('q'),
    category: query.get('category'),
    room: query.get('room'),
    sort: query.get('sort'),
  })],
  ['GET', /^\/services\/([^/]+)$/, ({ params: [id] }) => store.getService(id)],

  ['GET', /^\/addresses$/, () => store.listAddresses()],
  ['POST', /^\/addresses$/, ({ body }) => store.addAddress(body)],
  ['PATCH', /^\/addresses\/([^/]+)$/, ({ params: [id], body }) => store.updateAddress(id, body)],
  ['DELETE', /^\/addresses\/([^/]+)$/, ({ params: [id] }) => store.deleteAddress(id)],

  ['GET', /^\/bookings$/, ({ query }) => store.listBookings(query.get('status'))],
  ['POST', /^\/bookings$/, ({ body }) => store.createBooking(body)],
  ['GET', /^\/bookings\/([^/]+)$/, ({ params: [id] }) => store.getBooking(id)],
  ['PATCH', /^\/bookings\/([^/]+)$/, ({ params: [id], body }) => store.updateBooking(id, body)],

  ['POST', /^\/payments\/checkout-session$/, ({ body }) => store.createCheckoutSession(body.booking_id, body.payment_method)],
  ['POST', /^\/payments\/confirm$/, ({ body }) => store.confirmPayment(body.booking_id, body)],
  ['POST', /^\/payments\/pay-after-service$/, ({ body }) => store.confirmPayAfterService(body.booking_id)],
  ['GET', /^\/payments$/, () => store.listPayments()],
  ['GET', /^\/payments\/([^/]+)$/, ({ params: [id] }) => store.getPayment(id)],
];

export function handleMockRequest(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const [path, queryString] = endpoint.split('?');
  const query = new URLSearchParams(queryString || '');
  const body = options.body ? JSON.parse(options.body) : {};

  for (const [routeMethod, pattern, handler] of ROUTES) {
    if (routeMethod !== method) continue;
    const match = path.match(pattern);
    if (match) return { data: handler({ params: match.slice(1), query, body }) };
  }

  throw new ApiError(`Unsupported mock endpoint: ${method} ${path}`, 404);
}
