import { defineConfig } from 'vitest/config';

// Two test tiers live under this one config:
//   - tests/unit/**       — zero-I/O pure-function tests plus mocked-pool
//     tests for controllers/services (no live infrastructure required).
//     Run via `npm run test:unit` (also what CI's fast "Unit Tests" gate uses).
//   - tests/integration/** — supertest-driven HTTP tests against the real
//     Express app wired to a real, migrated MySQL database. Run via
//     `npm run test:integration`, after `npm run migrate` has been applied
//     against the target database (see README/CI for the exact env vars).
//
// Both are declared here (rather than as two separate Vitest configs) so a
// single `npm run test:coverage` run can produce one combined coverage
// report across both tiers — the coverage claim in docs/ARCHITECTURE.md is
// only meaningful if it reflects everything that actually gets executed,
// not just the pure-function subset.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.js', 'tests/integration/**/*.test.js'],
    environment: 'node',
    setupFiles: ['./tests/setup.js'],
    // Integration tests spin up real HTTP round-trips against a real MySQL
    // connection; the default 5s Vitest timeout is comfortably enough
    // locally but too tight for a loaded CI runner's first connection.
    testTimeout: 20000,
    hookTimeout: 20000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'lcov', 'html'],
      reportsDirectory: './coverage',
      include: ['src/**/*.js'],
      exclude: [
        // CLI entry points / one-shot scripts: exercised in CI via real
        // `npm run migrate` invocations against a live database, not via
        // Vitest — instrumenting them would only measure whether the file
        // parses, not whether the migration logic is correct.
        'src/migrations/**',
        // Static Swagger/OpenAPI document configuration — no branching
        // logic, purely declarative JSDoc-driven config.
        'src/config/swagger.js'
      ],
      thresholds: {
        lines: 70,
        statements: 70,
        functions: 70,
        branches: 60
      }
    }
  }
});
