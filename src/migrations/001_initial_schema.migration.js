// Initial schema migration. This captures the tables that were previously
// created imperatively (and non-idempotently-versioned) inside
// initializeDatabase() in src/config/database.js. The column definitions here
// are copied as-is from that function so this migration is a faithful
// snapshot of the schema at the time migrations were introduced — this is
// NOT the place to make schema improvements (e.g. promoting category/mood to
// real ENUM columns is intentionally deferred; see docs/ARCHITECTURE.md
// Future Improvements for why).
//
// `CREATE TABLE IF NOT EXISTS` is used deliberately (not a bare `CREATE
// TABLE`) so this migration is safe to run against a database that was
// already bootstrapped by the legacy initializeDatabase() path — running it
// there is a no-op rather than an error, which matters for a live project
// mid-migration-adoption where existing deployments have the tables already.

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function up({ pool }) {
  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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

  await pool.query(`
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
}

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function down({ pool }) {
  // Reverse dependency order (children before parents) to satisfy FK constraints.
  await pool.query('DROP TABLE IF EXISTS recurring_expenses');
  await pool.query('DROP TABLE IF EXISTS savings_goals');
  await pool.query('DROP TABLE IF EXISTS chat_messages');
  await pool.query('DROP TABLE IF EXISTS chat_sessions');
  await pool.query('DROP TABLE IF EXISTS notifications');
  await pool.query('DROP TABLE IF EXISTS achievements');
  await pool.query('DROP TABLE IF EXISTS tokens');
  await pool.query('DROP TABLE IF EXISTS budgets');
  await pool.query('DROP TABLE IF EXISTS expenses');
  await pool.query('DROP TABLE IF EXISTS users');
}
