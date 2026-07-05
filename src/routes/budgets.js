import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import {
  createBudget,
  getBudgets,
  getBudgetStatus,
  predictBudget,
  validateCreateBudget,
  validateListBudgets
} from '../controllers/budgetsController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Budgets
 *   description: Budget management and tracking endpoints
 */

/**
 * @swagger
 * /api/budgets:
 *   post:
 *     summary: Create a new budget
 *     description: Set a monthly budget limit for a specific category
 *     tags: [Budgets]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - category
 *               - limit
 *               - month
 *             properties:
 *               category:
 *                 type: string
 *                 enum: [Food, Transport, Entertainment, Housing, Health, Shopping, Other]
 *                 description: Budget category
 *                 example: Food
 *               limit:
 *                 type: number
 *                 format: float
 *                 minimum: 1
 *                 maximum: 999999.99
 *                 description: Monthly budget limit in dollars
 *                 example: 500.00
 *               month:
 *                 type: string
 *                 pattern: '^\d{4}-\d{2}$'
 *                 description: Budget month in YYYY-MM format
 *                 example: 2024-01
 *     responses:
 *       201:
 *         description: Budget created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 budget:
 *                   $ref: '#/components/schemas/Budget'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post('/', authRequired, validateCreateBudget, createBudget);

/**
 * @swagger
 * /api/budgets:
 *   get:
 *     summary: Get user budgets
 *     description: Retrieve budgets for the authenticated user, paginated and sortable
 *     tags: [Budgets]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *         description: Number of budgets to return
 *       - in: query
 *         name: skip
 *         schema: { type: integer, minimum: 0, default: 0 }
 *         description: Number of budgets to skip
 *       - in: query
 *         name: sortBy
 *         schema: { type: string, enum: [created_at, month, category, limit_amount], default: created_at }
 *         description: Field to sort by
 *       - in: query
 *         name: order
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *         description: Sort direction
 *     responses:
 *       200:
 *         description: Budgets retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 budgets:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Budget'
 *                 total: { type: integer }
 *                 limit: { type: integer }
 *                 skip: { type: integer }
 *                 hasMore: { type: boolean }
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/', authRequired, validateListBudgets, getBudgets);

/**
 * @swagger
 * /api/budgets/status:
 *   get:
 *     summary: Get budget status
 *     description: Get current month budget status with spending vs limits
 *     tags: [Budgets]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Budget status retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 month:
 *                   type: string
 *                   description: Current month in YYYY-MM format
 *                   example: 2024-01
 *                 status:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       budget:
 *                         $ref: '#/components/schemas/Budget'
 *                       spent:
 *                         type: number
 *                         format: float
 *                         description: Amount spent in this category
 *                         example: 350.25
 *                       remaining:
 *                         type: number
 *                         format: float
 *                         description: Remaining budget amount
 *                         example: 149.75
 *                       percentage:
 *                         type: number
 *                         format: float
 *                         description: Percentage of budget used
 *                         example: 70.05
 *                       alert:
 *                         type: string
 *                         enum: [null, warning, exceeded]
 *                         description: Budget alert status
 *                         example: warning
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/status', authRequired, getBudgetStatus);

/**
 * @swagger
 * /api/budgets/predict:
 *   get:
 *     summary: Get a budget suggestion
 *     description: Suggests a budget limit using a 3-month moving average of spending, adjusted for a simple month-over-month trend. This is a deterministic statistical calculation, not a machine-learning prediction.
 *     tags: [Budgets]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Budget suggestion retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 suggestedBudget:
 *                   type: number
 *                   format: float
 *                   description: Suggested budget amount (3-month average with trend adjustment)
 *                   example: 450.00
 *                 basis:
 *                   type: string
 *                   enum: [no-data, avg-3-months]
 *                   description: Basis for the suggestion (avg-3-months always includes the trend adjustment described above)
 *                   example: avg-3-months
 *                 monthsConsidered:
 *                   type: integer
 *                   description: Number of months used for prediction
 *                   example: 3
 *                 raw:
 *                   type: array
 *                   items:
 *                     type: number
 *                   description: Raw spending data used for prediction
 *                   example: [400.25, 450.50, 425.75]
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/predict', authRequired, predictBudget);

export default router;
