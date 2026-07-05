#!/usr/bin/env node
// Simple concurrent-request load test. k6 is not available in this
// environment (no internet-installable binary in the sandbox this project
// was built in — see docs/ARCHITECTURE.md for the honest disclosure), so
// this is the "simpler concurrent-request script" fallback explicitly
// anticipated for that case. It measures real wall-clock latency and
// throughput against a real running instance of this app — no mocking, no
// simulation.
//
// Usage:
//   node scripts/loadTest.js <baseUrl> <path> <bearerToken> [concurrency] [totalRequests]
//
// Example:
//   node scripts/loadTest.js http://localhost:3456 /api/expenses "$TOKEN" 20 200

function percentile(sortedMs, p) {
  const index = Math.min(sortedMs.length - 1, Math.floor((p / 100) * sortedMs.length));
  return sortedMs[index];
}

async function fireOne(url, token) {
  const start = performance.now();
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  const elapsedMs = performance.now() - start;
  return { status: response.status, elapsedMs };
}

async function runBatch(url, token, batchSize) {
  const results = await Promise.all(Array.from({ length: batchSize }, () => fireOne(url, token)));
  return results;
}

async function main() {
  const [, , baseUrl, path, token, concurrencyArg, totalArg] = process.argv;
  if (!baseUrl || !path) {
    console.error('Usage: node scripts/loadTest.js <baseUrl> <path> [bearerToken] [concurrency] [totalRequests]');
    process.exitCode = 1;
    return;
  }

  const concurrency = Number(concurrencyArg) || 20;
  const total = Number(totalArg) || 200;
  const url = `${baseUrl.replace(/\/$/, '')}${path}`;

  console.log(`Load-testing ${url}\n  concurrency=${concurrency}  totalRequests=${total}\n`);

  const allResults = [];
  const overallStart = performance.now();
  let remaining = total;
  while (remaining > 0) {
    const batchSize = Math.min(concurrency, remaining);
    const batch = await runBatch(url, token, batchSize);
    allResults.push(...batch);
    remaining -= batchSize;
  }
  const overallElapsedSeconds = (performance.now() - overallStart) / 1000;

  const latencies = allResults.map((r) => r.elapsedMs).sort((a, b) => a - b);
  const statusCounts = allResults.reduce((acc, r) => {
    acc[r.status] = (acc[r.status] || 0) + 1;
    return acc;
  }, {});

  const avg = latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length;
  const throughput = total / overallElapsedSeconds;

  console.log('Results:');
  console.log(`  Total requests:   ${total}`);
  console.log(`  Wall-clock time:  ${overallElapsedSeconds.toFixed(2)}s`);
  console.log(`  Throughput:       ${throughput.toFixed(1)} req/s`);
  console.log(`  Latency avg:      ${avg.toFixed(2)}ms`);
  console.log(`  Latency p50:      ${percentile(latencies, 50).toFixed(2)}ms`);
  console.log(`  Latency p95:      ${percentile(latencies, 95).toFixed(2)}ms`);
  console.log(`  Latency p99:      ${percentile(latencies, 99).toFixed(2)}ms`);
  console.log(`  Status codes:     ${JSON.stringify(statusCounts)}`);
}

main().catch((error) => {
  console.error('Load test failed:', error);
  process.exitCode = 1;
});
