import { Router } from 'express';
import { authController } from '../controllers/auth.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import { loginBody, profileBody, registerBody } from '../schemas.js';

export function authRouter({ pool, jwtSecret }) {
  const router = Router();
  const auth = authController({ pool, jwtSecret });
  const needsLogin = requireAuth(jwtSecret);

  router.post('/register', validate('body', registerBody), auth.register);
  router.post('/login', validate('body', loginBody), auth.login);
  router.post('/logout', auth.logout);
  router.get('/me', needsLogin, auth.showMe);
  router.patch('/me', needsLogin, validate('body', profileBody), auth.updateMe);
  return router;
}
