import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getEnvConfig, __resetEnvConfigForTests } from '../../../src/config/env.js';

// Regression coverage for the critical finding in the code-review audit:
// src/middleware/auth.js used to read `process.env.JWT_SECRET` independently
// of this module, with its own fallback to the same insecure placeholder,
// which meant this module's production guard never actually protected token
// signing/verification. The fix collapses both call sites onto this single
// getEnvConfig() implementation. These tests assert the guard itself is
// strict (fails hard, in every environment) so a future regression that
// reintroduces a second, divergent secret-reading path would need to also
// break these assertions to go unnoticed.

describe('getEnvConfig — JWT_SECRET hardening', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    __resetEnvConfigForTests();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    __resetEnvConfigForTests();
  });

  it('throws if JWT_SECRET is unset, regardless of NODE_ENV', () => {
    delete process.env.JWT_SECRET;
    process.env.NODE_ENV = 'development';
    expect(() => getEnvConfig()).toThrow(/JWT_SECRET must be set/i);
  });

  it('throws if JWT_SECRET is the well-known insecure placeholder, even outside production', () => {
    process.env.JWT_SECRET = 'dev_secret_change_me';
    process.env.NODE_ENV = 'development';
    expect(() => getEnvConfig()).toThrow(/JWT_SECRET must be set/i);
  });

  it('throws for common NODE_ENV misconfigurations that a deny-list on "production" would miss', () => {
    // This is the exact class of bug the audit flagged: a deny-list check
    // ("only refuse the default in production") fails open for a typo'd or
    // non-canonical environment name. The fix removed the NODE_ENV gate
    // entirely for this check, so it must also fail for 'staging'/'prod'.
    for (const nodeEnv of ['staging', 'prod', 'PRODUCTION', undefined]) {
      __resetEnvConfigForTests();
      process.env.JWT_SECRET = 'dev_secret_change_me';
      if (nodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = nodeEnv;
      expect(() => getEnvConfig(), `expected throw for NODE_ENV=${nodeEnv}`).toThrow(/JWT_SECRET must be set/i);
    }
  });

  it('returns a config object when JWT_SECRET is a real secret', () => {
    process.env.JWT_SECRET = 'a-sufficiently-long-random-test-secret';
    process.env.NODE_ENV = 'development';
    const config = getEnvConfig();
    expect(config.jwtSecret).toBe('a-sufficiently-long-random-test-secret');
    expect(config.nodeEnv).toBe('development');
  });

  it('caches the resolved config across repeated calls (single source of truth)', () => {
    process.env.JWT_SECRET = 'a-sufficiently-long-random-test-secret';
    process.env.NODE_ENV = 'development';
    const first = getEnvConfig();
    process.env.JWT_SECRET = 'a-different-secret-that-should-not-be-picked-up';
    const second = getEnvConfig();
    expect(second).toBe(first);
    expect(second.jwtSecret).toBe('a-sufficiently-long-random-test-secret');
  });

  it('throws in production if CORS_ORIGINS is unset', () => {
    process.env.JWT_SECRET = 'a-sufficiently-long-random-test-secret';
    process.env.NODE_ENV = 'production';
    delete process.env.CORS_ORIGINS;
    expect(() => getEnvConfig()).toThrow(/CORS_ORIGINS must be set/i);
  });

  it('defaults CORS_ORIGINS to localhost outside production', () => {
    process.env.JWT_SECRET = 'a-sufficiently-long-random-test-secret';
    process.env.NODE_ENV = 'development';
    delete process.env.CORS_ORIGINS;
    const config = getEnvConfig();
    expect(config.corsOrigins).toContain('http://localhost:3000');
  });
});
