// Adds tamper-evidence to the audit log via hash-chaining: every row stores
// a SHA-256 hash of its own content plus the previous row's hash (like a
// minimal blockchain/git-commit-object structure). If any historical row is
// modified or deleted out of band (e.g. by someone with direct DB access —
// exactly the threat model named in docs/ARCHITECTURE.md's "audit log has no
// integrity protection" disclosure), every hash from that point forward
// fails to recompute, and AuditLogService.verifyChainIntegrity() detects
// exactly where the chain broke.
//
// `prev_hash`/`hash` are nullable because existing rows written before this
// migration have no hash — they are treated as pre-chain legacy entries
// (see verifyChainIntegrity's header comment), not retroactively hashed
// (retroactively computing a hash for historical rows would itself be
// something an attacker with DB access could just as easily fake, so it
// would not add real integrity value).

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function up({ pool }) {
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND COLUMN_NAME = 'hash'`
  );
  if (columns.length === 0) {
    await pool.query(`
      ALTER TABLE audit_logs
      ADD COLUMN prev_hash CHAR(64) NULL AFTER request_id,
      ADD COLUMN hash CHAR(64) NULL AFTER prev_hash
    `);
  }
}

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function down({ pool }) {
  await pool.query('ALTER TABLE audit_logs DROP COLUMN prev_hash, DROP COLUMN hash');
}
