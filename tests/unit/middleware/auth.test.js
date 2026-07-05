import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { signToken, verifyToken, authRequired, requireRole } from '../../../src/middleware/auth.js';
import { __resetEnvConfigForTests } from '../../../src/config/env.js';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

describe('auth middleware', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    process.env.JWT_SECRET = 'a-sufficiently-long-random-test-secret';
    __resetEnvConfigForTests();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    __resetEnvConfigForTests();
  });

  describe('signToken / verifyToken', () => {
    it('signs a token that verifies back to the same payload', () => {
      const token = signToken({ id: 'user-1', email: 'a@b.com' });
      const decoded = verifyToken(token);
      expect(decoded.id).toBe('user-1');
      expect(decoded.email).toBe('a@b.com');
    });

    it('defaults to a 2h expiry unless overridden', () => {
      const token = signToken({ id: 'user-1' });
      const decoded = jwt.decode(token);
      const lifetimeSeconds = decoded.exp - decoded.iat;
      expect(lifetimeSeconds).toBe(2 * 60 * 60);
    });

    it('honors an explicit expiresIn override', () => {
      const token = signToken({ id: 'user-1' }, { expiresIn: '15m' });
      const decoded = jwt.decode(token);
      expect(decoded.exp - decoded.iat).toBe(15 * 60);
    });

    it('rejects a token signed with a different secret', () => {
      const foreignToken = jwt.sign({ id: 'attacker' }, 'a-completely-different-secret');
      expect(() => verifyToken(foreignToken)).toThrow();
    });

    // Regression test for the audited vulnerability: this file must never
    // silently fall back to a known/public secret. If JWT_SECRET is missing
    // or is the well-known placeholder, signing/verifying must throw rather
    // than succeed with a forgeable secret.
    it('refuses to sign a token when JWT_SECRET is unset', () => {
      delete process.env.JWT_SECRET;
      __resetEnvConfigForTests();
      expect(() => signToken({ id: 'user-1' })).toThrow(/JWT_SECRET must be set/i);
    });

    it('refuses to sign a token when JWT_SECRET is the known insecure placeholder', () => {
      process.env.JWT_SECRET = 'dev_secret_change_me';
      __resetEnvConfigForTests();
      expect(() => signToken({ id: 'user-1' })).toThrow(/JWT_SECRET must be set/i);
    });
  });

  describe('authRequired', () => {
    it('rejects requests with no Authorization header', () => {
      const req = mockReq({ headers: {} });
      const res = mockRes();
      const next = mockNext();

      authRequired(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Missing token' });
      expect(next).not.toHaveBeenCalled();
    });

    it('rejects a malformed Authorization header (no Bearer prefix)', () => {
      const req = mockReq({ headers: { authorization: 'Basic abc123' } });
      const res = mockRes();
      const next = mockNext();

      authRequired(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    it('rejects an invalid/garbage token', () => {
      const req = mockReq({ headers: { authorization: 'Bearer not-a-real-token' } });
      const res = mockRes();
      const next = mockNext();

      authRequired(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Invalid or expired token' });
      expect(next).not.toHaveBeenCalled();
    });

    it('rejects an expired token', () => {
      const expiredToken = signToken({ id: 'user-1' }, { expiresIn: '-1s' });
      const req = mockReq({ headers: { authorization: `Bearer ${expiredToken}` } });
      const res = mockRes();
      const next = mockNext();

      authRequired(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    it('rejects a refresh token used against a protected route', () => {
      const refreshToken = signToken({ id: 'user-1', type: 'refresh' });
      const req = mockReq({ headers: { authorization: `Bearer ${refreshToken}` } });
      const res = mockRes();
      const next = mockNext();

      authRequired(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Refresh token cannot be used for this endpoint' });
      expect(next).not.toHaveBeenCalled();
    });

    it('attaches the decoded payload to req.user and calls next() for a valid access token', () => {
      const token = signToken({ id: 'user-1', email: 'a@b.com' });
      const req = mockReq({ headers: { authorization: `Bearer ${token}` } });
      const res = mockRes();
      const next = mockNext();

      authRequired(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.user.id).toBe('user-1');
      expect(req.user.email).toBe('a@b.com');
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe('requireRole', () => {
    it('rejects with 403 when req.user is absent (must run after authRequired)', () => {
      const req = mockReq({ user: undefined });
      const res = mockRes();
      const next = mockNext();
      requireRole('admin')(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });

    it('rejects a non-admin user with 403', () => {
      const req = mockReq({ user: { id: 'u1', role: 'user' } });
      const res = mockRes();
      const next = mockNext();
      requireRole('admin')(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({ error: 'Insufficient permissions for this action' });
      expect(next).not.toHaveBeenCalled();
    });

    it('allows an admin user through', () => {
      const req = mockReq({ user: { id: 'u1', role: 'admin' } });
      const res = mockRes();
      const next = mockNext();
      requireRole('admin')(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });

    it('supports multiple allowed roles', () => {
      const req = mockReq({ user: { id: 'u1', role: 'support' } });
      const res = mockRes();
      const next = mockNext();
      requireRole('admin', 'support')(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    });
  });
});
