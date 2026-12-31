import { describe, expect, it } from 'vitest';
import { TIME_SLOTS } from '../lib/constants';
import { slotToISO } from '../lib/dates';
import { getSlotError, lastBookableDay } from '../lib/slots';

const NOW = new Date('2026-11-05T09:00:00+05:30');
const INVALID = 'Please choose a valid date and time.';
const PASSED = 'That time has already passed. Please choose a later one.';
const TOO_FAR = 'Please choose a date within the next 90 days.';
const NOT_A_SLOT = 'Please choose one of the arrival slots.';
const at = (text) => new Date(text).toISOString();

describe('getSlotError', () => {
  it('allows every slot from now to 90 days ahead', () => {
    for (const slot of TIME_SLOTS.slice(1)) expect(getSlotError(slotToISO('2026-11-05', slot), NOW)).toBeNull();
    for (const slot of TIME_SLOTS) expect(getSlotError(slotToISO('2027-02-03', slot), NOW)).toBeNull();
  });

  it.each([
    ['after the last day', at('2027-02-04T08:00:00+05:30'), TOO_FAR],
    ['when the slot starts', at('2026-11-05T08:00:00+05:30'), PASSED],
    ['between slots', at('2026-11-06T11:00:00+05:30'), NOT_A_SLOT],
    ['a second after a slot starts', at('2026-11-06T10:00:01+05:30'), NOT_A_SLOT],
    ['at 8 PM, when the last slot ends', at('2026-11-06T20:00:00+05:30'), NOT_A_SLOT],
    ['at 10 AM in another country', '2026-11-06T10:00:00.000Z', NOT_A_SLOT],
    ['on a day that does not exist', '2027-01-32T04:30:00.000Z', INVALID],
    ['on 31 November', '2026-11-31T04:30:00.000Z', INVALID],
    ['without a time zone', '2026-11-06T10:00', INVALID],
    ['with only a day', '2026-11-06', INVALID],
    ['as a number', Date.parse('2026-11-06T10:00:00+05:30'), INVALID],
    ['with nothing', null, INVALID],
    ['with nothing at all', undefined, INVALID],
    ['with text', 'tomorrow', INVALID],
  ])('refuses a visit %s', (_name, scheduledAt, message) => {
    expect(getSlotError(scheduledAt, NOW)).toBe(message);
  });

  it('refuses a slot from the moment it starts', () => {
    const slot = at('2026-11-05T10:00:00+05:30');
    expect(getSlotError(slot, new Date('2026-11-05T09:59:59+05:30'))).toBeNull();
    expect(getSlotError(slot, new Date('2026-11-05T10:00:00+05:30'))).toBe(PASSED);
  });

  it('counts the 90 days from the day in India', () => {
    expect(lastBookableDay(new Date('2026-11-04T18:29:00Z'))).toBe('2027-02-02'); // 11:59 pm on 4 November
    expect(lastBookableDay(new Date('2026-11-04T18:30:00Z'))).toBe('2027-02-03'); // midnight
  });
});
