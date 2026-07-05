import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { getEnvConfig } from '../config/env.js';

// SECURITY: this file used to read `process.env.JWT_SECRET` directly with its
// own `|| 'dev_secret_change_me'` fallback, independent of the guard in
// src/config/env.js. That meant the "fail hard in production" check in
// env.js never actually protected the code path that signs/verifies every
// token, because this file never called it. There is now exactly one place
// JWT_SECRET is read from and validated (src/config/env.js), and this module
// depends on it rather than re-implementing (and silently diverging from) the
// same logic. getEnvConfig() throws if JWT_SECRET is unset or left as the
// well-known placeholder, in every environment — see env.js for why this is
// not scoped to `NODE_ENV === 'production'` only.
function getJwtSecret() {
  return getEnvConfig().jwtSecret;
}

// BUG FIX (found while writing the refresh-token-rotation integration test):
// jwt.sign() is a pure function of {header, payload, secret} — `iat` is only
// second-precision, so two tokens signed for the same user with the same
// `opts` (e.g. signup immediately followed by a refresh, or two rapid
// rotations) within the same wall-clock second produced byte-identical JWTs.
// That silently defeats refresh-token rotation's actual security purpose:
// after rotating, the old refresh token is supposed to become invalid going
// forward (TokenService.deleteByToken + TokenService.create with a new
// token), but if the "new" token string is identical to the "old" one, the
// old (potentially already-compromised) token string remains usable. Adding
// a random `jti` (JWT ID) claim — standard practice, RFC 7519 §4.1.7 —
// guarantees every signed token is unique regardless of timing.
export function signToken(payload, opts = {}) {
  return jwt.sign({ ...payload, jti: randomUUID() }, getJwtSecret(), { expiresIn: '2h', ...opts });
}

export function verifyToken(token) {
  return jwt.verify(token, getJwtSecret());
}

export function authRequired(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    const decoded = verifyToken(token);
    if (decoded?.type === 'refresh') {
      return res.status(401).json({ error: 'Refresh token cannot be used for this endpoint' });
    }
    req.user = decoded;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}
