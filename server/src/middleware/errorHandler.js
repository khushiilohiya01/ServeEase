import { ApiError } from '../catalogue.js';

// what went wrong when Express couldn't read a request
const UNREADABLE = {
  'entity.parse.failed': 'The request body is not valid JSON.',
  'entity.too.large': 'The request body is too large.',
};

export function errorHandler(err, req, res, next) {
  // our own errors are written for the user
  if (err instanceof ApiError) {
    return res.status(err.status).json({ message: err.message, errors: err.errors });
  }

  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ message: UNREADABLE[err.type] ?? 'The request could not be read.', errors: null });
  }

  // the message is left out of the log, as it can hold private details such as an email
  const calls = String(err.stack).split('\n').filter((line) => line.startsWith('    at '));
  console.error([`Unexpected error: ${err.code ?? err.name}`, ...calls].join('\n'));

  // part of the answer has gone out already, so let Express close the connection
  if (res.headersSent) return next(new Error('The answer was cut off'));
  res.status(500).json({ message: 'Something went wrong. Please try again.', errors: null });
}
