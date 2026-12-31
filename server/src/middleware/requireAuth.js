import { ApiError } from '../catalogue.js';
import { readToken } from '../tokens.js';

export const signInError = () => new ApiError('Please sign in to continue', 401);

// Sets req.userId from the token. This is the only place a user id comes from.
export function requireAuth(jwtSecret) {
  return (req, res, next) => {
    const [, token] = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '') ?? [];
    const userId = token && readToken(token, jwtSecret);
    if (!userId) throw signInError();
    req.userId = userId;
    next();
  };
}
