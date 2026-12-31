import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler } from './middleware/errorHandler.js';
import { requestLog } from './middleware/requestLog.js';
import { addressesRouter } from './routes/addresses.js';
import { authRouter } from './routes/auth.js';
import { bookingsRouter } from './routes/bookings.js';
import { paymentsRouter } from './routes/payments.js';
import { servicesRouter } from './routes/services.js';

// Builds the app without starting it, so tests can use it directly
export function createApp({ corsOrigins, jwtSecret, pool, trustProxy = 0 }) {
  const app = express();
  // With 0, X-Forwarded-For is ignored, so nobody can fake their address to avoid the limits
  app.set('trust proxy', trustProxy);

  app.use(requestLog);
  app.use(helmet());
  app.use(cors({
    origin: corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));
  app.use(express.json({ limit: '20kb' }));

  app.get('/health', (req, res) => res.json({ data: { status: 'ok' } }));
  app.use('/auth', authRouter({ pool, jwtSecret }));
  app.use('/services', servicesRouter);
  app.use('/addresses', addressesRouter({ pool, jwtSecret }));
  app.use('/bookings', bookingsRouter({ pool, jwtSecret }));
  app.use('/payments', paymentsRouter({ pool, jwtSecret }));

  app.use((req, res) => res.status(404).json({ message: 'Not found', errors: null }));
  app.use(errorHandler);
  return app;
}
