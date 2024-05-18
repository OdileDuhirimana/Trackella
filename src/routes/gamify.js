import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { getStats, getAchievements, checkAndAwardAchievements } from '../controllers/gamifyController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Gamification
 *   description: Gamification system with XP, levels, and achievements
 */

/**
 * @swagger
 * /api/gamify/stats:
 *   get:
 *     summary: Get user gamification stats
 *     description: Get user's XP, level, and current month statistics
 *     tags: [Gamification]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User stats retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 xp:
 *                   type: integer
 *                   description: Total experience points
 *                   example: 250
 *                 level:
 *                   type: integer
 *                   description: Current user level
 *                   example: 3
 *                 achievements:
 *                   type: array
 *                   items:
 *                     type: string
 *                   description: Recently earned achievements
 *                   example: [First Step, Consistency Streak]
 *                 total:
 *                   type: number
 *                   format: float
 *                   description: Total spending this month
 *                   example: 1250.75
 *                 count:
 *                   type: integer
 *                   description: Number of expenses this month
 *                   example: 25
 *                 uniqueDays:
 *                   type: integer
 *                   description: Number of unique days with expenses
 *                   example: 15
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/stats', authRequired, getStats);

/**
 * @swagger
 * /api/gamify/achievements:
 *   get:
 *     summary: Get user achievements
 *     description: Get all achievements earned by the user
 *     tags: [Gamification]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Achievements retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 achievements:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Achievement'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/achievements', authRequired, getAchievements);

/**
 * @swagger
 * /api/gamify/check-achievements:
 *   post:
 *     summary: Check and award new achievements
 *     description: Check user's activity and award new achievements based on spending patterns
 *     tags: [Gamification]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Achievement check completed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 newAchievements:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                         format: uuid
 *                         description: Achievement ID
 *                       badge:
 *                         type: string
 *                         description: Achievement badge name
 *                         example: Budget Master
 *                       description:
 *                         type: string
 *                         description: Achievement description
 *                         example: Stayed under all budgets this month
 *                 total:
 *                   type: integer
 *                   description: Total number of achievements earned
 *                   example: 5
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post('/check-achievements', authRequired, checkAndAwardAchievements);

export default router;
