import { TIME_SLOTS } from '../lib/constants';
import { addDays, slotToISO, toDateKey } from '../lib/dates';

// A slot that can be booked: 10 AM in India, this many days from today
export const slotInDays = (days) => slotToISO(toDateKey(addDays(new Date(), days)), TIME_SLOTS[1]);
