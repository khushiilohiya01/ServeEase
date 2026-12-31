import { Router } from 'express';
import { bookingsController } from '../controllers/bookings.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import { bookingBody, bookingChanges, bookingsQuery } from '../schemas.js';

export function bookingsRouter({ pool, jwtSecret }) {
  const router = Router();
  const bookings = bookingsController({ pool });

  router.use(requireAuth(jwtSecret));
  router.param('id', bookings.checkId);

  router.get('/', validate('query', bookingsQuery), bookings.list);
  router.post('/', validate('body', bookingBody), bookings.create);
  router.get('/:id', bookings.show);
  router.patch('/:id', validate('body', bookingChanges), bookings.update);
  return router;
}
