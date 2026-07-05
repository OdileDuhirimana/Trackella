// Adds the audit_logs table backing src/services/auditLogService.js.
//
// Design notes (see docs/ARCHITECTURE.md "Tradeoffs" for the full writeup):
// - `user_id` has no FK/CASCADE to `users`: audit entries must survive user
//   deletion (an audit trail that disappears when the audited account is
//   deleted defeats the point of auditing). It is nullable to support
//   pre-authentication events like a failed login against a non-existent email.
// - `metadata` is JSON for flexibility across very different action shapes
//   (a login has no "target"; an export has a format; a delete has an id)
//   without needing a wide sparse column set.
// - No foreign key + no CASCADE is a deliberate exception to this codebase's
//   otherwise-consistent "always FK with ON DELETE CASCADE" rule — audit logs
//   are the one table where cascading deletion is the wrong default.

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function up({ pool }) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(36) NULL,
      action VARCHAR(100) NOT NULL,
      target_id VARCHAR(36) NULL,
      metadata JSON NULL,
      ip_address VARCHAR(64) NULL,
      request_id VARCHAR(64) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_audit_user_created (user_id, created_at),
      INDEX idx_audit_action (action)
    )
  `);
}

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function down({ pool }) {
  await pool.query('DROP TABLE IF EXISTS audit_logs');
}
