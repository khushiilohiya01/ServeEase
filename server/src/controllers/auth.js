import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { ApiError } from '../catalogue.js';
import { signInError } from '../middleware/requireAuth.js';
import { findLogin, findUser, insertUser, updateUser } from '../queries/users.js';
import { MAX_PASSWORD_BYTES } from '../schemas.js';
import { createToken } from '../tokens.js';

const BCRYPT_COST = 12;

// Compared when the email is unknown, so that answer takes as long as a wrong password
const UNKNOWN_USER_HASH = await bcrypt.hash(randomUUID(), BCRYPT_COST);

export function authController({ pool, jwtSecret }) {
  async function register(req, res) {
    const { password, ...details } = req.valid.body;
    const password_hash = await bcrypt.hash(password, BCRYPT_COST);

    let id;
    try {
      id = await insertUser(pool, { ...details, password_hash });
    } catch (err) {
      if (!isUsedEmail(err)) throw err;
      const message = 'An account with this email already exists. Please sign in.';
      throw new ApiError(message, 409, { email: message });
    }
    res.status(201).json({ data: await findUser(pool, id) });
  }

  async function login(req, res) {
    const { email, password } = req.valid.body;
    const found = await findLogin(pool, email);
    const matches = await bcrypt.compare(password, found?.password_hash ?? UNKNOWN_USER_HASH);
    // bcrypt ignores the end of a password that is too long, so it could match by mistake
    const isTooLong = Buffer.byteLength(password) > MAX_PASSWORD_BYTES;
    if (!found || !matches || isTooLong) throw new ApiError('Incorrect email or password', 401);

    res.json({ data: { token: createToken(found.id, jwtSecret), user: await findUser(pool, found.id) } });
  }

  // The browser deletes its token. The server keeps no list of logins, so there is nothing to end here.
  function logout(req, res) {
    res.json({ data: null });
  }

  async function showMe(req, res) {
    const user = await findUser(pool, req.userId);
    if (!user) throw signInError(); // the account was deleted
    res.json({ data: user });
  }

  async function updateMe(req, res) {
    await updateUser(pool, req.userId, req.valid.body);
    return showMe(req, res);
  }

  return { register, login, logout, showMe, updateMe };
}

function isUsedEmail(err) {
  return err.code === 'ER_DUP_ENTRY' && err.sqlMessage.endsWith("'users.uq_users_email'");
}
