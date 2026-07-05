import { Umzug } from 'umzug';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/database.js';

// Migration runner built on Umzug, backed by a `migrations` tracking table in
// the same MySQL database (Umzug's built-in storage adapters are Sequelize-
// or MongoDB-oriented; this project has neither, so a small custom storage
// adapter talks to mysql2 directly — consistent with the rest of the
// codebase's "plain mysql2, no ORM" convention documented in
// docs/ARCHITECTURE.md's Tradeoffs section).
//
// WHY this replaces the old approach: `initializeDatabase()` in
// src/config/database.js ran `CREATE TABLE IF NOT EXISTS` unconditionally on
// every boot. That has no rollback path, no ordering guarantee beyond source
// order, and no record of what has already been applied — three separate
// "wait, did this run already?" bugs waiting to happen as the schema evolves.
// Migrations are additive here: initializeDatabase() is left in place for
// backward-compatible fresh-boot convenience in dev/CI, but the schema itself
// is now also expressed as an ordered, versioned migration history that a
// production deployment can run explicitly and audit.

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIGRATIONS_TABLE = 'schema_migrations';

/**
 * Minimal Umzug storage backed by a MySQL table. Only the three methods
 * Umzug's storage contract requires are implemented.
 */
const mysqlStorage = {
  async logMigration({ name }) {
    await pool.execute(
      `INSERT INTO ${MIGRATIONS_TABLE} (name, applied_at) VALUES (?, NOW())`,
      [name]
    );
  },
  async unlogMigration({ name }) {
    await pool.execute(`DELETE FROM ${MIGRATIONS_TABLE} WHERE name = ?`, [name]);
  },
  async executed() {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
        name VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const [rows] = await pool.query(`SELECT name FROM ${MIGRATIONS_TABLE} ORDER BY applied_at ASC`);
    return rows.map((row) => row.name);
  }
};

export function createMigrator() {
  return new Umzug({
    migrations: {
      glob: ['*.migration.js', { cwd: __dirname }],
      resolve: ({ name, path: migrationPath, context }) => {
        return {
          name,
          up: async () => {
            const migration = await import(migrationPath);
            return migration.up(context);
          },
          down: async () => {
            const migration = await import(migrationPath);
            return migration.down(context);
          }
        };
      }
    },
    context: { pool },
    storage: mysqlStorage,
    logger: console
  });
}

/**
 * CLI entry point: `node src/migrations/runner.js up|down|status`.
 * Kept intentionally tiny — this is not meant to grow into a general CLI
 * framework, just enough to run migrations in CI/deploy and locally.
 */
async function main() {
  const command = process.argv[2] || 'up';
  const migrator = createMigrator();

  try {
    if (command === 'up') {
      const applied = await migrator.up();
      console.log(`Applied ${applied.length} migration(s):`, applied.map((m) => m.name));
    } else if (command === 'down') {
      const reverted = await migrator.down();
      console.log('Reverted:', reverted.map((m) => m.name));
    } else if (command === 'status') {
      const pending = await migrator.pending();
      const executed = await migrator.executed();
      console.log('Applied:', executed.map((m) => m.name));
      console.log('Pending:', pending.map((m) => m.name));
    } else {
      console.error(`Unknown command "${command}". Use: up | down | status`);
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

const isMainModule = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) {
  main().catch((error) => {
    console.error('Migration failed:', error);
    process.exitCode = 1;
  });
}
