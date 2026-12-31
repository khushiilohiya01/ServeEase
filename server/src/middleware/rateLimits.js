import { rateLimit } from 'express-rate-limit';
import { ApiError } from '../catalogue.js';

const MINUTE = 60 * 1000;

// Counts for each IP address, in memory, so a restart clears them
function limitTo(limit, windowMs, options) {
  return rateLimit({
    limit,
    windowMs,
    legacyHeaders: false,
    standardHeaders: true, // also adds Retry-After to a refusal
    handler: (req, res, next) => next(new ApiError('Too many attempts. Please try again later.', 429)),
    ...options,
  });
}

// Called once per app, so each app has its own counts
export function createRateLimits() {
  return {
    // only a wrong email or password counts
    login: limitTo(10, 15 * MINUTE, {
      skipSuccessfulRequests: true,
      requestWasSuccessful: (req, res) => res.statusCode !== 401,
    }),
    register: limitTo(5, 60 * MINUTE),
  };
}
