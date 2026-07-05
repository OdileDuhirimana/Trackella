import { query } from 'express-validator';
import { AuditLogService } from '../services/auditLogService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { parsePagination, buildPageMeta } from '../shared/pagination.js';

// Admin-only surface: cross-user audit log viewer. This is the concrete
// role-gated endpoint the audit reports asked for (AUTH-05 / SEC-02) —
// gating is enforced at the route layer (authRequired + requireRole('admin')
// in src/routes/admin.js), not here, so this controller is intentionally
// "dumb": it trusts that anything reaching it has already been authorized.

export async function listAuditLogs(req, res, next) {
  try {
    const { limit, skip } = parsePagination(req.query);
    const { userId, action } = req.query;

    const [auditLogs, total] = await Promise.all([
      AuditLogService.findAll({ limit, skip, userId, action }),
      AuditLogService.countAll({ userId, action })
    ]);

    res.json({ auditLogs, ...buildPageMeta(total, limit, skip) });
  } catch (e) {
    next(e);
  }
}

// Exposes the hash-chain integrity check (src/services/auditLogService.js)
// as an on-demand admin action, rather than only as an internal function
// nothing ever calls — an integrity check that can't actually be run by
// anyone isn't a real control. A production deployment would also run this
// on a schedule (e.g. a cron job alongside scripts/healthCheck.js) and
// alert on `valid: false`; wiring that scheduler is future work, but the
// check itself is real and callable today.
export async function verifyAuditLogIntegrity(req, res, next) {
  try {
    const result = await AuditLogService.verifyChainIntegrity();
    res.json(result);
  } catch (e) {
    next(e);
  }
}

export const validateListAuditLogs = [
  query('userId').optional().isUUID().withMessage('userId must be a valid UUID'),
  query('action').optional().isString().isLength({ max: 100 }).withMessage('action must be a string of at most 100 characters'),
  query('limit').optional().isInt({ min: 1, max: 200 }).withMessage('limit must be between 1 and 200'),
  query('skip').optional().isInt({ min: 0 }).withMessage('skip must be a non-negative integer'),
  handleValidationErrors
];
