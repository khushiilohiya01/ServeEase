// Service search and cart prices
import { SERVICES, getServiceNumericPrice, normalizeBhk, normalizeQuantity } from '../data/servicesData.js';
import { ApiError } from './apiError.js';
import { priceBreakdown } from './pricing.js';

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

export function searchServices({ q, category, room, sort } = {}) {
  let list = [...SERVICES];
  if (category && category !== 'all') list = list.filter((s) => s.category === category);
  if (room && room !== 'all') list = list.filter((s) => s.rooms.includes(room));

  const query = q?.trim().toLowerCase().replace(/\s+/g, ' ');
  if (query) list = list.filter((s) => matchesQuery(s, query));

  if (SORTERS[sort]) list.sort(SORTERS[sort]);
  return list;
}

export function getService(id) {
  const service = SERVICES.find((s) => s.id === id);
  if (!service) throw new ApiError('Service not found', 404);
  return service;
}

// Prices the chosen items, [{ serviceId, bhk, quantity }]. Prices come from the
// catalogue, never from the items themselves.
export function priceItems(items) {
  const lines = items.map((item) => {
    const service = getService(item.serviceId);
    const bhk = normalizeBhk(service.pricing, item.bhk);
    const quantity = normalizeQuantity(service.pricing, item.quantity);
    return {
      serviceId: service.id,
      name: service.name,
      pricing: service.pricing,
      bhk,
      quantity,
      price: getServiceNumericPrice(service, bhk, quantity),
    };
  });
  return { lines, ...priceBreakdown(lines.reduce((sum, line) => sum + line.price, 0)) };
}
