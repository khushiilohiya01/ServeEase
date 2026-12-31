import { Router } from 'express';
import { listServices, showService } from '../controllers/services.js';
import { validate } from '../middleware/validate.js';
import { servicesQuery } from '../schemas.js';

export const servicesRouter = Router();

servicesRouter.get('/', validate('query', servicesQuery), listServices);
servicesRouter.get('/:id', showService);
