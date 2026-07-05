import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { exportUserData, validateExportQuery } from '../controllers/exportsController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Exports
 *   description: Export user data snapshots for portability and backups
 */
/**
 * @swagger
 * /api/exports/me:
 *   get:
 *     summary: Export authenticated user data
 *     description: Returns JSON or CSV export depending on `format` query parameter.
 *     tags: [Exports]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [json, csv]
 *           default: json
 */
router.get('/me', authRequired, validateExportQuery, exportUserData);

export default router;
