import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { getAnalytics } from '../controllers/moodsController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Mood Tracking
 *   description: Mood-spending correlation analysis
 */

/**
 * @swagger
 * /api/moods/analytics:
 *   get:
 *     summary: Get mood-spending analytics
 *     description: Analyze correlation between user moods and spending patterns
 *     tags: [Mood Tracking]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Mood analytics retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 byMood:
 *                   type: object
 *                   additionalProperties:
 *                     type: object
 *                     properties:
 *                       mood:
 *                         type: string
 *                         description: Mood name
 *                         example: happy
 *                       avg:
 *                         type: number
 *                         format: float
 *                         description: Average spending when in this mood
 *                         example: 45.25
 *                       total:
 *                         type: number
 *                         format: float
 *                         description: Total spending when in this mood
 *                         example: 225.50
 *                       count:
 *                         type: integer
 *                         description: Number of expenses with this mood
 *                         example: 5
 *                 insight:
 *                   type: string
 *                   description: Templated insight naming the mood with the highest average spend (simple aggregation, not machine-generated)
 *                   example: You tend to spend more when you're stressed. Consider finding alternative ways to cope with this emotion.
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/analytics', authRequired, getAnalytics);

export default router;
