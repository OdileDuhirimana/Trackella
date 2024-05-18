import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { getNotifications, markNotificationRead, checkBudgetAlerts } from '../controllers/notificationsController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Notifications
 *   description: Notification system for budget alerts and updates
 */

/**
 * @swagger
 * /api/notifications:
 *   get:
 *     summary: Get user notifications
 *     description: Retrieve all unread notifications for the authenticated user
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notifications retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 notifications:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Notification'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/', authRequired, getNotifications);

/**
 * @swagger
 * /api/notifications/{id}/read:
 *   put:
 *     summary: Mark notification as read
 *     description: Mark a specific notification as read
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Notification ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     responses:
 *       200:
 *         description: Notification marked as read
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Success'
 *             example:
 *               message: Notification marked as read
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.put('/:id/read', authRequired, markNotificationRead);

/**
 * @swagger
 * /api/notifications/check-budget-alerts:
 *   post:
 *     summary: Check budget alerts
 *     description: Check current month budgets and generate alerts for exceeded or warning budgets
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Budget alerts checked successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 alerts:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       budget:
 *                         type: string
 *                         description: Budget category
 *                         example: Food
 *                       percentage:
 *                         type: number
 *                         format: float
 *                         description: Percentage of budget used
 *                         example: 85.5
 *                       alert:
 *                         type: string
 *                         enum: [warning, exceeded]
 *                         description: Alert type
 *                         example: warning
 *                 month:
 *                   type: string
 *                   description: Current month
 *                   example: 2024-01
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post('/check-budget-alerts', authRequired, checkBudgetAlerts);

export default router;
