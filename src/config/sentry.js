import * as Sentry from '@sentry/node';
import { getEnvConfig } from './env.js';

// Minimal, opt-in error-tracking integration.
//
// WHY opt-in rather than required: this project has no live deployment yet
// (see docs/ARCHITECTURE.md), and there is no reason a missing SENTRY_DSN
// should ever prevent local development, CI, or a future deploy from
// booting — unlike JWT_SECRET, a missing error-tracking DSN is not a
// security regression, just reduced observability. `Sentry.captureException`
// is safe to call even when `init()` was never invoked (the SDK no-ops
// without a configured client), so the rest of the codebase (src/app.js's
// centralized error handler) can call it unconditionally without checking
// whether Sentry is actually configured.
let initialized = false;

export function initSentry() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) {
    return false;
  }
  if (initialized) {
    return true;
  }

  const { nodeEnv } = getEnvConfig();
  Sentry.init({
    dsn,
    environment: nodeEnv,
    // Full error capture, minimal performance-tracing overhead by default.
    // A production deployment with real traffic should tune this down
    // further (or up, if trace visibility becomes valuable) — 0.1 is a
    // reasonable starting point that avoids sending 100% of request traces
    // to a free-tier Sentry quota.
    tracesSampleRate: nodeEnv === 'production' ? 0.1 : 0
  });
  initialized = true;
  return true;
}

export function isSentryEnabled() {
  return initialized;
}

// Test-only escape hatch, mirroring src/config/env.js's
// __resetEnvConfigForTests — lets specs exercise both the "not yet
// initialized" and "already initialized" branches within one test file.
// Never called from production code paths.
export function __resetSentryForTests() {
  initialized = false;
}

export { Sentry };
