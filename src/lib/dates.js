// Visits happen in India, so days and slots are always in Indian time, wherever the
// visitor is. Days are YYYY-MM-DD keys. Saved times are ISO timestamps in UTC.

export const INDIA_TIME_ZONE = 'Asia/Kolkata';
const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000; // +05:30 all year, India doesn't change its clocks

export function toDateKey(date = new Date()) {
  return new Date(date.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

// "02:00 PM - 04:00 PM" -> { hours: 14, minutes: 0 }
export function parseSlotStart(slot) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(slot || '');
  if (!match) return null;
  let hours = Number(match[1]) % 12;
  if (match[3].toUpperCase() === 'PM') hours += 12;
  return { hours, minutes: Number(match[2]) };
}

export function slotToDate(dateKey, slot) {
  const start = parseSlotStart(slot);
  const [y, m, d] = (dateKey || '').split('-').map(Number);
  if (!start || !y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d, start.hours, start.minutes) - INDIA_OFFSET_MS);
}

export function slotToISO(dateKey, slot) {
  const date = slotToDate(dateKey, slot);
  return date ? date.toISOString() : null;
}

export function isSlotInPast(dateKey, slot, now = new Date()) {
  const date = slotToDate(dateKey, slot);
  return !date || date <= now;
}

// Earliest slot that hasn't started yet, today or later.
export function firstOpenSlot(slots, now = new Date()) {
  for (let i = 0; i < 14; i++) {
    const date = toDateKey(addDays(now, i));
    const slot = slots.find((s) => !isSlotInPast(date, s, now));
    if (slot) return { date, slot };
  }
  return { date: toDateKey(now), slot: slots[0] };
}
