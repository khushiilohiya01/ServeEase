import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler } from './middleware/errorHandler.js';
import { requestLog } from './middleware/requestLog.js';
import { authRouter } from './routes/auth.js';
import { servicesRouter } from './routes/services.js';

// Builds the app without starting it, so tests can use it directly
export function createApp({ corsOrigins, jwtSecret, pool }) {
  const app = express();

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

  app.use((req, res) => res.status(404).json({ message: 'Not found', errors: null }));
  app.use(errorHandler);
  return app;
}
