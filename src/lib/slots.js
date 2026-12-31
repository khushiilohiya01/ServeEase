// When a visit can be booked. The pages, the mock store and the API all use this rule.
import { TIME_SLOTS } from './constants.js';
import { addDays, slotToISO, toDateKey } from './dates.js';

const MAX_DAYS_AHEAD = 90;

export function lastBookableDay(now = new Date()) {
  return toDateKey(addDays(now, MAX_DAYS_AHEAD));
}

// Why a visit can't be booked for this time, or null if it can. Takes the text slotToISO returns.
export function getSlotError(scheduledAt, now = new Date()) {
  const time = new Date(scheduledAt);
  // Date turns 31 February into 3 March, so check that it still reads the same
  if (Number.isNaN(time.getTime()) || time.toISOString() !== scheduledAt) return 'Please choose a valid date and time.';
  if (time <= now) return 'That time has already passed. Please choose a later one.';

  const day = toDateKey(time);
  if (day > lastBookableDay(now)) return `Please choose a date within the next ${MAX_DAYS_AHEAD} days.`;
  const isSlotStart = TIME_SLOTS.some((slot) => slotToISO(day, slot) === scheduledAt);
  return isSlotStart ? null : 'Please choose one of the arrival slots.';
}
