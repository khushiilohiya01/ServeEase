import { Router } from 'express';
import { paymentsController } from '../controllers/payments.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import { confirmPaymentBody, paymentBody } from '../schemas.js';

export function paymentsRouter({ pool, jwtSecret }) {
  const router = Router();
  const payments = paymentsController({ pool });

  router.use(requireAuth(jwtSecret));

  router.get('/', payments.list);
  router.post('/checkout-session', validate('body', paymentBody), payments.startCheckout);
  router.post('/confirm', validate('body', confirmPaymentBody), payments.confirm);
  router.post('/pay-after-service', validate('body', paymentBody), payments.payAfterService);
  return router;
}
