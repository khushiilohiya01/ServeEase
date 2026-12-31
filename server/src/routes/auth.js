import { Router } from 'express';
import { authController } from '../controllers/auth.js';
import { createRateLimits } from '../middleware/rateLimits.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import { loginBody, profileBody, registerBody } from '../schemas.js';

export function authRouter({ pool, jwtSecret }) {
  const router = Router();
  const auth = authController({ pool, jwtSecret });
  const needsLogin = requireAuth(jwtSecret);
  const limits = createRateLimits();

  // checked before counting, so a typing mistake doesn't use up an attempt
  router.post('/register', validate('body', registerBody), limits.register, auth.register);
  router.post('/login', validate('body', loginBody), limits.login, auth.login);
  router.post('/logout', auth.logout);
  router.get('/me', needsLogin, auth.showMe);
  router.patch('/me', needsLogin, validate('body', profileBody), auth.updateMe);
  return router;
}
