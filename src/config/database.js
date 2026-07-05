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

// Initialize database tables
export async function initializeDatabase() {
  try {
    await ensureDatabaseExists();
    const connection = await pool.getConnection();
    const databaseName = getSafeDatabaseName();
    
    // Create database if it doesn't exist
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${databaseName}\``);
    await connection.query(`USE \`${databaseName}\``);
    
    // Create users table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(36) PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        username VARCHAR(100),
        password_hash VARCHAR(255) NOT NULL,
        xp INT DEFAULT 0,
        level INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    
    // Create expenses table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS expenses (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        category VARCHAR(100) NOT NULL,
        description TEXT,
        date TIMESTAMP NOT NULL,
        mood VARCHAR(50),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user_date (user_id, date),
        INDEX idx_user_category (user_id, category)
      )
    `);
    
    // Create budgets table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS budgets (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        category VARCHAR(100) NOT NULL,
        limit_amount DECIMAL(10,2) NOT NULL,
        month VARCHAR(7) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_user_category_month (user_id, category, month)
      )
    `);
    
    // Create tokens table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS tokens (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        token VARCHAR(500) NOT NULL,
        type ENUM('refresh', 'access') DEFAULT 'refresh',
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_token (token),
        INDEX idx_user_id (user_id)
      )
    `);
    
    // Create achievements table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS achievements (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        badge VARCHAR(100) NOT NULL,
        description TEXT,
        earned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_user_badge (user_id, badge)
      )
    `);
    
    // Create notifications table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        type VARCHAR(50) NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        data JSON,
        read_status BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user_read (user_id, read_status)
      )
    `);
    
    // Create chat_sessions table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS chat_sessions (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        title VARCHAR(255) NOT NULL,
        status ENUM('active', 'closed', 'archived') DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    const [statusColumnRows] = await connection.query(
      `
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = ?
        AND TABLE_NAME = 'chat_sessions'
        AND COLUMN_NAME = 'status'
      `,
      [databaseName]
    );
    if (!statusColumnRows.length) {
      await connection.query(`
        ALTER TABLE chat_sessions
        ADD COLUMN status ENUM('active', 'closed', 'archived') DEFAULT 'active'
      `);
    }
    
    // Create chat_messages table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id VARCHAR(36) PRIMARY KEY,
        session_id VARCHAR(36) NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        role ENUM('user', 'assistant') NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_session (session_id)
      )
    `);

    // Create savings_goals table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS savings_goals (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        title VARCHAR(255) NOT NULL,
        target_amount DECIMAL(10,2) NOT NULL,
        current_amount DECIMAL(10,2) DEFAULT 0,
        target_date DATE,
        status ENUM('active', 'completed', 'paused') DEFAULT 'active',
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user_status (user_id, status),
        INDEX idx_target_date (target_date)
      )
    `);

    // Create recurring_expenses table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS recurring_expenses (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        category VARCHAR(100) NOT NULL,
        description TEXT,
        mood VARCHAR(50),
        cadence ENUM('daily', 'weekly', 'monthly') NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE,
        is_active BOOLEAN DEFAULT TRUE,
        last_generated_at DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user_active (user_id, is_active),
        INDEX idx_start_date (start_date)
      )
    `);
    
    connection.release();
    console.log('✅ Database tables initialized successfully');
    return true;
  } catch (error) {
    console.error('❌ Database initialization failed:', error.message);
    return false;
  }
}

export { pool };
export default pool;
