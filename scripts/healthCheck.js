#!/usr/bin/env node
// Minimal uptime/monitoring check: pings a deployed instance's /health
// endpoint and exits non-zero on failure, so it can be wired into any
// scheduler (GitHub Actions cron, an external uptime service that supports
// a "run a script" check, a cron job on a VM, etc).
//
// HONESTY NOTE: this project has no live deployment yet (see
// docs/ARCHITECTURE.md and the Render blueprint's own disclosure). This
// script and its companion .github/workflows/uptime.yml are real,
// functional monitoring infrastructure — they are just not yet pointed at a
// reachable URL. Without HEALTH_CHECK_URL configured, this exits 0
// (success) rather than failing a scheduled CI run for an infrastructure
// gap that isn't a code defect; once a deployment exists, setting
// HEALTH_CHECK_URL (as a GitHub Actions repository variable or secret)
// activates real checks with no further code changes.

const TIMEOUT_MS = 10_000;

async function checkHealth(baseUrl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/health`, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const body = await response.json();
    if (body.status !== 'ok') {
      throw new Error(`Unexpected health payload: ${JSON.stringify(body)}`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const baseUrl = process.env.HEALTH_CHECK_URL;

  if (!baseUrl) {
    console.log('ℹ️  HEALTH_CHECK_URL is not set — no live deployment configured yet, skipping.');
    process.exit(0);
  }

  try {
    const result = await checkHealth(baseUrl);
    console.log(`✅ ${baseUrl}/health is healthy:`, result);
    process.exit(0);
  } catch (error) {
    console.error(`❌ Health check failed for ${baseUrl}/health:`, error.message);
    process.exit(1);
  }
}

main();
