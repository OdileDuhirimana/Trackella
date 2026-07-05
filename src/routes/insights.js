import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import {
  getAnalyticsSummary,
  getAnalyticsPie,
  getAnalyticsLine,
  getAIInsights,
  getStory,
  getFinancialHealth,
  getSpendingAnomalies,
  validateTimeframeQuery,
  validateHealthQuery,
  validateAnomaliesQuery
} from '../controllers/insightsController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Analytics & Insights
 *   description: Financial analytics, insights, and data visualization endpoints
 */

/**
 * @swagger
 * /api/insights/summary:
 *   get:
 *     summary: Get spending analytics summary
 *     description: Get comprehensive spending summary with totals, averages, and top categories
 *     tags: [Analytics & Insights]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: timeframe
 *         schema:
 *           type: string
 *           enum: [weekly, monthly]
 *           default: monthly
 *         description: Time period for analysis
 *         example: monthly
 *     responses:
 *       200:
 *         description: Analytics summary retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 timeframe:
 *                   type: string
 *                   description: Analysis timeframe
 *                   example: monthly
 *                 total:
 *                   type: number
 *                   format: float
 *                   description: Total spending amount
 *                   example: 1250.75
 *                 count:
 *                   type: integer
 *                   description: Number of expenses
 *                   example: 25
 *                 average:
 *                   type: number
 *                   format: float
 *                   description: Average expense amount
 *                   example: 50.03
 *                 topCategory:
 *                   type: object
 *                   properties:
 *                     category:
 *                       type: string
 *                       example: Food
 *                     amount:
 *                       type: number
 *                       format: float
 *                       example: 450.25
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/summary', authRequired, validateTimeframeQuery, getAnalyticsSummary);

/**
 * @swagger
 * /api/insights/pie:
 *   get:
 *     summary: Get category breakdown (pie chart data)
 *     description: Get spending breakdown by category for pie chart visualization
 *     tags: [Analytics & Insights]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: timeframe
 *         schema:
 *           type: string
 *           enum: [weekly, monthly]
 *           default: monthly
 *         description: Time period for analysis
 *         example: monthly
 *     responses:
 *       200:
 *         description: Pie chart data retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 labels:
 *                   type: array
 *                   items:
 *                     type: string
 *                   description: Category names
 *                   example: [Food, Transport, Entertainment, Housing]
 *                 values:
 *                   type: array
 *                   items:
 *                     type: number
 *                   description: Spending amounts by category
 *                   example: [450.25, 200.50, 150.00, 300.00]
 *                 colorScheme:
 *                   type: array
 *                   items:
 *                     type: string
 *                   description: Colors for chart visualization
 *                   example: ['#ff6384', '#36a2eb', '#cc65fe', '#ffce56']
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/pie', authRequired, validateTimeframeQuery, getAnalyticsPie);

/**
 * @swagger
 * /api/insights/line:
 *   get:
 *     summary: Get spending trends (line chart data)
 *     description: Get spending trends over time for line chart visualization
 *     tags: [Analytics & Insights]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: timeframe
 *         schema:
 *           type: string
 *           enum: [weekly, monthly]
 *           default: monthly
 *         description: Time period for analysis
 *         example: monthly
 *     responses:
 *       200:
 *         description: Line chart data retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       date:
 *                         type: string
 *                         format: date
 *                         description: Date for weekly data
 *                         example: 2024-01-15
 *                       month:
 *                         type: string
 *                         description: Month for monthly data
 *                         example: 2024-01
 *                       total:
 *                         type: number
 *                         format: float
 *                         description: Total spending for the period
 *                         example: 1250.75
 *                 timeframe:
 *                   type: string
 *                   description: Analysis timeframe
 *                   example: monthly
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/line', authRequired, validateTimeframeQuery, getAnalyticsLine);

/**
 * @swagger
 * /api/insights/ai:
 *   get:
 *     summary: Get rule-based spending insights
 *     description: Compares current vs. previous month spending against fixed thresholds (e.g. >15% change, >40% weekend share) to surface templated observations. Deterministic rule evaluation, not a machine-learning model.
 *     tags: [Analytics & Insights]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Insights retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 month:
 *                   type: string
 *                   description: Analysis month
 *                   example: 2024-01
 *                 insights:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       type:
 *                         type: string
 *                         enum: [warning, success, info, insight]
 *                         description: Insight type
 *                         example: warning
 *                       title:
 *                         type: string
 *                         description: Insight title
 *                         example: Spending Increase Detected
 *                       message:
 *                         type: string
 *                         description: Detailed insight message
 *                         example: Your spending increased by 15% compared to last month
 *                 summary:
 *                   type: object
 *                   properties:
 *                     currentTotal:
 *                       type: number
 *                       format: float
 *                       description: Current month total spending
 *                       example: 1250.75
 *                     lastMonthTotal:
 *                       type: number
 *                       format: float
 *                       description: Previous month total spending
 *                       example: 1087.50
 *                     changePercent:
 *                       type: number
 *                       format: float
 *                       description: Percentage change from last month
 *                       example: 15.0
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/ai', authRequired, getAIInsights);

/**
 * @swagger
 * /api/insights/health:
 *   get:
 *     summary: Get financial health score
 *     description: Weighted 0-100 score based on budget adherence, spending consistency, discretionary balance, and tracking discipline
 *     tags: [Analytics & Insights]
 *     security:
 *       - bearerAuth: []
 */
router.get('/health', authRequired, validateHealthQuery, getFinancialHealth);

/**
 * @swagger
 * /api/insights/anomalies:
 *   get:
 *     summary: Detect unusual spending
 *     description: Flags statistically unusual transactions based on user history
 *     tags: [Analytics & Insights]
 *     security:
 *       - bearerAuth: []
 */
router.get('/anomalies', authRequired, validateAnomaliesQuery, getSpendingAnomalies);

/**
 * @swagger
 * /api/insights/story:
 *   get:
 *     summary: Get financial story
 *     description: Get a narrative summary of the user's financial activity
 *     tags: [Analytics & Insights]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Financial story retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 title:
 *                   type: string
 *                   description: Story title
 *                   example: Your Monthly Story
 *                 summary:
 *                   type: string
 *                   description: Narrative summary of financial activity
 *                   example: You spent $1,250.75 so far. Most went to Food. Your priciest day tends to be Friday. Keep going — small shifts make big differences!
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/story', authRequired, getStory);

export default router;
