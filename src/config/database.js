import mysql from 'mysql2/promise';

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function parseDatabaseUrl(databaseUrl) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch (error) {
    throw new Error('Invalid DATABASE_URL format. Expected mysql://user:pass@host:3306/dbname');
  }

  const protocol = parsed.protocol.replace(':', '');
  if (!['mysql', 'mysql2'].includes(protocol)) {
    throw new Error('DATABASE_URL must use mysql:// protocol for Trackella.');
  }

  const database = parsed.pathname.replace(/^\//, '');
  if (!database) {
    throw new Error('DATABASE_URL must include a database name in the path.');
  }

  return {
    host: parsed.hostname,
    user: decodeURIComponent(parsed.username || 'root'),
    password: decodeURIComponent(parsed.password || ''),
    database,
    port: parsed.port ? Number(parsed.port) : 3306
  };
}

function buildDbConfig() {
  const fromUrl = process.env.DATABASE_URL ? parseDatabaseUrl(process.env.DATABASE_URL) : null;

  const config = {
    host: fromUrl?.host || process.env.DB_HOST || 'localhost',
    user: fromUrl?.user || process.env.DB_USER || 'root',
    password: fromUrl?.password || process.env.DB_PASSWORD || '',
    database: fromUrl?.database || process.env.DB_NAME || 'trackella_db',
    port: fromUrl?.port || Number(process.env.DB_PORT) || 3306,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    // Without this, mysql2 returns DECIMAL columns (expenses.amount,
    // budgets.limit_amount, savings_goals.target_amount/current_amount) as
    // strings, while several controllers construct their own response
    // objects with real JS numbers (e.g. ExpenseService.create's return
    // value). That inconsistency — the same field is a number from a create
    // response and a numeric string from a list/get response — is a real API
    // contract bug, not just a cosmetic quirk: it surfaced directly from an
    // integration test asserting `amount` by strict equality. Rounding error
    // for realistic monetary amounts at JS's 64-bit float precision is not a
    // practical concern here (DECIMAL(10,2) values are always well within
    // Number.isSafeInteger range even at 100x for cent-precision math).
    decimalNumbers: true,
    // FIX (found during exhaustive functional re-verification): mysql2
    // defaults to `timezone: 'local'`, meaning it converts DATE/DATETIME
    // values to/from JS Date objects using the *host server's* local
    // timezone. Every date computation elsewhere in this codebase
    // (src/shared/dateUtils.js, recurringController.js's toDateOnly/
    // addCadence, budgetStatus.js) is written entirely in terms of UTC
    // (getUTCFullYear/getUTCMonth/getUTCDate, Date.UTC(...)). Those two
    // assumptions only happen to agree when the host's local timezone is
    // UTC+0. On a host set to any other timezone (verified with
    // Africa/Kigali, UTC+2), a plain DATE column round-trips through a
    // silent local-time reinterpretation: a recurring expense rule created
    // with startDate "2026-04-04" came back from the database as
    // 2026-04-03T22:00:00Z — one calendar day *earlier* once the app's own
    // UTC-based `toDateOnly()` strips the time component. That single day
    // of drift then propagates through every cadence calculation in
    // processDueRecurringExpenses, silently generating expenses on the
    // wrong dates. Pinning the driver's timezone to UTC ('Z') makes the
    // driver's read/write conversions agree with the UTC arithmetic already
    // used everywhere else in this codebase, independent of what timezone
    // the host OS happens to be configured with.
    timezone: 'Z'
  };

  if (toBool(process.env.DB_SSL, false)) {
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
}

const dbConfig = buildDbConfig();

function getBootstrapConfig() {
  const { database, ...bootstrapConfig } = dbConfig;
  return bootstrapConfig;
}

function getSafeDatabaseName() {
  const name = dbConfig.database;
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    throw new Error('Invalid DB_NAME. Only letters, numbers, and underscores are allowed.');
  }
  return name;
}

async function ensureDatabaseExists() {
  const databaseName = getSafeDatabaseName();
  const bootstrapConnection = await mysql.createConnection(getBootstrapConfig());
  try {
    await bootstrapConnection.query(`CREATE DATABASE IF NOT EXISTS \`${databaseName}\``);
  } finally {
    await bootstrapConnection.end();
  }
}

// Create connection pool
const pool = mysql.createPool(dbConfig);

// Test database connection
export async function testConnection() {
  try {
    await ensureDatabaseExists();
    const connection = await pool.getConnection();
    console.log('✅ MySQL database connected successfully');
    connection.release();
    return true;
  } catch (error) {
    console.error('❌ MySQL database connection failed:', error.message);
    return false;
  }
}

// Initialize database schema.
//
// This delegates to the Umzug migration runner (src/migrations/runner.js)
// instead of inlining `CREATE TABLE IF NOT EXISTS` statements directly, for
// two reasons documented in docs/ARCHITECTURE.md ("Tradeoffs"):
//   1. It previously duplicated the entire schema definition that also had to
//      be kept in sync with src/migrations/001_initial_schema.migration.js;
//      one source of truth for schema removes that drift risk entirely.
//   2. The previous version acquired a pooled connection via
//      `pool.getConnection()` and only called `connection.release()` on the
//      success path — if any statement threw, the connection was never
//      released back to the pool, silently shrinking the pool's capacity by
//      one on every failed boot/restart. Migrations run over `pool.query`
//      directly (no manually-checked-out connection to leak), and the
//      surrounding try/finally here is kept anyway as defense in depth for
//      any future code path that does check out a connection.
export async function initializeDatabase() {
  let connection;
  try {
    await ensureDatabaseExists();
    connection = await pool.getConnection();
    const databaseName = getSafeDatabaseName();
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${databaseName}\``);
    await connection.query(`USE \`${databaseName}\``);
  } finally {
    if (connection) connection.release();
  }

  const { createMigrator } = await import('../migrations/runner.js');
  const migrator = createMigrator();
  await migrator.up();

  console.log('✅ Database schema up to date (migrations applied)');
  return true;
}

export { pool };
export default pool;
