import jwt from 'jsonwebtoken';

export function createToken(userId, secret) {
  return jwt.sign({}, secret, { algorithm: 'HS256', subject: String(userId), expiresIn: '24h' });
}

// Returns the user id, or null if the token is expired, altered or not ours
export function readToken(token, secret) {
  try {
    return Number(jwt.verify(token, secret, { algorithms: ['HS256'] }).sub);
  } catch {
    return null;
  }
}
