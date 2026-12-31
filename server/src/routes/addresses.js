import { Router } from 'express';
import { addressesController } from '../controllers/addresses.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import { addressBody, addressChanges } from '../schemas.js';

export function addressesRouter({ pool, jwtSecret }) {
  const router = Router();
  const addresses = addressesController({ pool });

  router.use(requireAuth(jwtSecret));
  router.param('id', addresses.checkId);

  router.get('/', addresses.list);
  router.post('/', validate('body', addressBody), addresses.create);
  router.patch('/:id', validate('body', addressChanges), addresses.update);
  router.delete('/:id', addresses.remove);
  return router;
}
