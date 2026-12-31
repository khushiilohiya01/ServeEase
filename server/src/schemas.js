import { z } from 'zod';

// An unknown category, room or sort isn't an error: it finds nothing or keeps the usual order
export const servicesQuery = z.strictObject({
  q: z.string().max(100, 'Please search with 100 characters or fewer').optional(),
  category: z.string().max(40).optional(),
  room: z.string().max(40).optional(),
  sort: z.string().max(40).optional(),
});
