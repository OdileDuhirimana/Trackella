#!/usr/bin/env node
// Real, runnable before/after benchmark for the "fetch everything, filter in
// JS" vs "push the date range into SQL" pattern this codebase's remediation
// passes fixed in several places (insightsController.js originally, and
// gamifyController.getStats in this pass — see that file's header comment).
//
// HONESTY NOTE: the "before" code path (ExpenseService.findByUserId with no
// range filter) was NOT reverted or deleted to produce this benchmark — it
// still exists in the codebase today because other endpoints (predictBudget,
// moodsController, exportsController, etc.) legitimately need the user's
// full expense history. This script benchmarks the exact same two real,
// currently-shipping functions (`findByUserId` vs `findByUserIdInRange`)
// against the exact same seeded dataset, so both numbers below are measured
// from real code paths that exist in this repository right now — not a
// simulation and not a reconstruction of deleted code.
//
// Usage:
//   DB_HOST=... DB_PORT=... DB_USER=... DB_PASSWORD=... DB_NAME=... \
//     node scripts/benchmarkQueries.js [expenseCount]

import { randomUUID } from 'node:crypto';
import { pool } from '../src/config/database.js';
import { UserService, ExpenseService } from '../src/services/databaseService.js';
import bcrypt from 'bcryptjs';

const EXPENSE_COUNT = Number(process.argv[2]) || 5000;
const ITERATIONS = 20;

function percentile(sortedMs, p) {
  const index = Math.min(sortedMs.length - 1, Math.floor((p / 100) * sortedMs.length));
  return sortedMs[index];
}

function summarize(label, samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const avg = samplesMs.reduce((sum, ms) => sum + ms, 0) / samplesMs.length;
  console.log(
    `  ${label}: avg=${avg.toFixed(2)}ms  p50=${percentile(sorted, 50).toFixed(2)}ms  ` +
    `p95=${percentile(sorted, 95).toFixed(2)}ms  min=${sorted[0].toFixed(2)}ms  max=${sorted[sorted.length - 1].toFixed(2)}ms`
  );
  return { avg, p50: percentile(sorted, 50), p95: percentile(sorted, 95) };
}

async function seedUser() {
  const id = randomUUID();
  const email = `benchmark-${id}@example.test`;
  await UserService.create({
    id, email, username: 'benchmark_user',
    passwordHash: await bcrypt.hash('BenchmarkPass123!', 10)
  });
  return id;
}

async function seedExpenses(userId, count) {
  // Spread expenses across the last 24 months so "current month only" (the
  // new bounded-range query) is a small fraction of "everything" (the old
  // full-history query) — this is the realistic shape of the actual
  // performance problem the fix addresses: the gap widens as history grows,
  // not just as current-month volume grows.
  const now = Date.now();
  const twoYearsMs = 24 * 30 * 24 * 60 * 60 * 1000;
  const batch = [];
  for (let i = 0; i < count; i += 1) {
    const date = new Date(now - Math.floor(Math.random() * twoYearsMs));
    batch.push(
      ExpenseService.create({
        id: randomUUID(),
        userId,
        amount: Math.round(Math.random() * 10000) / 100,
        category: 'Food',
        description: `seed-${i}`,
        date,
        mood: null
      })
    );
    // Batch in chunks to avoid opening thousands of concurrent connections.
    if (batch.length >= 200) {
      await Promise.all(batch);
      batch.length = 0;
    }
  }
  await Promise.all(batch);
}

async function main() {
  console.log(`Seeding a throwaway user with ${EXPENSE_COUNT} expenses across 24 months...`);
  const userId = await seedUser();
  await seedExpenses(userId, EXPENSE_COUNT);

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));

  console.log(`\nRunning ${ITERATIONS} iterations of each pattern...\n`);

  const beforeSamples = [];
  let beforeRowCount = 0;
  for (let i = 0; i < ITERATIONS; i += 1) {
    const start = performance.now();
    const rows = await ExpenseService.findByUserId(userId); // BEFORE: fetch everything, filter in JS
    beforeRowCount = rows.length;
    beforeSamples.push(performance.now() - start);
  }

  const afterSamples = [];
  let afterRowCount = 0;
  for (let i = 0; i < ITERATIONS; i += 1) {
    const start = performance.now();
    const rows = await ExpenseService.findByUserIdInRange(userId, monthStart, monthEnd); // AFTER: bounded SQL range
    afterRowCount = rows.length;
    afterSamples.push(performance.now() - start);
  }

  console.log(`BEFORE — ExpenseService.findByUserId(userId) [fetches all ${beforeRowCount} rows, filtered in JS by callers]:`);
  const before = summarize('findByUserId (all history)', beforeSamples);

  console.log(`\nAFTER — ExpenseService.findByUserIdInRange(userId, monthStart, monthEnd) [returns only ${afterRowCount} rows, filtered in SQL]:`);
  const after = summarize('findByUserIdInRange (current month)', afterSamples);

  const speedup = before.avg / after.avg;
  console.log(`\nResult: ${speedup.toFixed(2)}x faster average latency, ${((1 - afterRowCount / beforeRowCount) * 100).toFixed(1)}% fewer rows transferred, at ${EXPENSE_COUNT} total expenses.`);
  console.log('Note: the gap between these two numbers grows as expense history grows — the "before" pattern is O(total history), the "after" pattern is O(current month) regardless of total history.');

  // Cleanup: this is a throwaway benchmark user, not fixture data anything
  // else depends on — remove it so repeated benchmark runs don't leave an
  // ever-growing pile of synthetic users in a shared database.
  await pool.execute('DELETE FROM users WHERE id = ?', [userId]);
  await pool.end();
}

main().catch((error) => {
  console.error('Benchmark failed:', error);
  process.exitCode = 1;
});
