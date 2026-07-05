import { vi } from 'vitest';

// Minimal Express req/res/next doubles shared by every controller unit test.
//
// WHY hand-rolled instead of a library like `node-mocks-http`: the
// controllers under test only ever touch a handful of `res` methods
// (`json`, `status`, `end`, `set`) and read a handful of `req` properties
// (`body`, `params`, `query`, `user`, `requestId`, `ip`). A tiny chainable
// fake that mirrors exactly that surface is easier to reason about in test
// assertions than a full HTTP mock library, and keeps these tests decoupled
// from a dependency whose behavior we don't otherwise need.

/**
 * @param {object} [overrides] - properties to merge onto the base req object
 */
export function mockReq(overrides = {}) {
  return {
    body: {},
    params: {},
    query: {},
    headers: {},
    user: { id: 'user-1', email: 'user@example.com' },
    requestId: 'test-request-id',
    ip: '127.0.0.1',
    ...overrides
  };
}

/**
 * Builds a chainable `res` fake. `res.status(x)` returns `res` itself (like
 * Express) so controller code such as `res.status(404).json(...)` works
 * unmodified. Every call is a vi.fn() so tests can assert on it directly.
 */
export function mockRes() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  res.end = vi.fn(() => res);
  res.set = vi.fn(() => res);
  res.setHeader = vi.fn(() => res);
  res.send = vi.fn(() => res);
  return res;
}

export function mockNext() {
  return vi.fn();
}

/**
 * Convenience bundle for the common `(req, res, next)` controller-call shape.
 * @param {object} [reqOverrides]
 */
export function mockExpress(reqOverrides = {}) {
  return {
    req: mockReq(reqOverrides),
    res: mockRes(),
    next: mockNext()
  };
}
