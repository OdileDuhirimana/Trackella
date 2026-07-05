import { Router } from 'express';
import { authRequired, requireRole } from '../middleware/auth.js';
import { listAuditLogs, validateListAuditLogs, verifyAuditLogIntegrity } from '../controllers/adminController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Admin
 *   description: Role-gated administrative endpoints (requires role=admin)
 */

/**
 * @swagger
 * /api/admin/audit-logs:
 *   get:
 *     summary: List audit log entries across all users (admin only)
 *     description: >
 *       Cross-user audit trail read, gated by requireRole('admin'). Regular
 *       users get 403; there is no client-controlled way to obtain an admin
 *       token (see scripts/promoteToAdmin.js).
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: userId
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Filter to a single user's audit entries
 *       - in: query
 *         name: action
 *         schema:
 *           type: string
 *         description: Filter to a single audit action (e.g. user.login_failure)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: skip
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Audit log entries retrieved successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Authenticated but not an admin
 */
router.get('/audit-logs', authRequired, requireRole('admin'), validateListAuditLogs, listAuditLogs);

/**
 * @swagger
 * /api/admin/audit-logs/verify-integrity:
 *   get:
 *     summary: Verify the audit log's tamper-evidence hash chain (admin only)
 *     description: >
 *       Recomputes the SHA-256 hash chain over every audit log row and
 *       reports whether it is intact, and if not, the id where it first
 *       diverges. Rows written before hash-chaining was introduced are
 *       treated as legacy and skipped (see AuditLogService.verifyChainIntegrity).
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Integrity check result
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Authenticated but not an admin
 */
router.get('/audit-logs/verify-integrity', authRequired, requireRole('admin'), verifyAuditLogIntegrity);

export default router;
