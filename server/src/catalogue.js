// The only file that imports code shared with the frontend, so prices and rules exist once
export { ApiError } from '../../src/lib/apiError.js';
export { getService, priceItems, searchServices } from '../../src/lib/catalogue.js';
export { addDays, slotToISO, toDateKey } from '../../src/lib/dates.js';
export { getPaymentStatusAfterCancel, getUpdateBlock } from '../../src/lib/bookings.js';
export { canPayOnline, getPaymentBlock } from '../../src/lib/payments.js';
export { getSlotError } from '../../src/lib/slots.js';
export { normalizeBhk, normalizeQuantity } from '../../src/data/servicesData.js';
