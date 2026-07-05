import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@sentry/node', () => ({
  init: vi.fn(),
  captureException: vi.fn()
}));

const Sentry = await import('@sentry/node');
const { initSentry, isSentryEnabled, __resetSentryForTests } = await import('../../../src/config/sentry.js');

describe('initSentry', () => {
  const ORIGINAL_DSN = process.env.SENTRY_DSN;

  beforeEach(() => {
    vi.clearAllMocks();
    __resetSentryForTests();
  });

  afterEach(() => {
    if (ORIGINAL_DSN === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = ORIGINAL_DSN;
  });

  it('is a no-op when SENTRY_DSN is not configured', () => {
    delete process.env.SENTRY_DSN;
    const result = initSentry();
    expect(result).toBe(false);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it('initializes the SDK once a DSN is provided', () => {
    process.env.SENTRY_DSN = 'https://example@sentry.io/1';
    const result = initSentry();
    expect(result).toBe(true);
    expect(Sentry.init).toHaveBeenCalledWith(expect.objectContaining({ dsn: 'https://example@sentry.io/1' }));
    expect(isSentryEnabled()).toBe(true);
  });

  it('does not re-initialize on subsequent calls (idempotent)', () => {
    process.env.SENTRY_DSN = 'https://example@sentry.io/1';
    initSentry();
    initSentry();
    expect(Sentry.init).toHaveBeenCalledTimes(1);
  });
});
