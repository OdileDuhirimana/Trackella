import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import {
  createExpense,
  getExpenses,
  getExpense,
  updateExpense,
  deleteExpense,
  getSummary,
  validateCreateExpense,
  validateUpdateExpense,
  validateExpenseId,
  validateListExpenses
} from '../controllers/expensesController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Expenses
 *   description: Expense management endpoints
 */

/**
 * @swagger
 * /api/expenses:
 *   post:
 *     summary: Create a new expense
 *     description: Add a new expense to the user's account
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - amount
 *             properties:
 *               amount:
 *                 type: number
 *                 format: float
 *                 minimum: 0.01
 *                 maximum: 999999.99
 *                 description: Expense amount in dollars
 *                 example: 25.50
 *               category:
 *                 type: string
 *                 enum: [Food, Transport, Entertainment, Housing, Health, Shopping, Other]
 *                 description: Expense category (auto-categorized if not provided)
 *                 example: Food
 *               description:
 *                 type: string
 *                 description: Expense description
 *                 example: Lunch at restaurant
 *               date:
 *                 type: string
 *                 format: date-time
 *                 description: Expense date (defaults to current time)
 *                 example: 2024-01-15T12:30:00Z
 *               mood:
 *                 type: string
 *                 enum: [happy, sad, stressed, excited, bored, anxious, calm, frustrated]
 *                 description: User mood when making the expense
 *                 example: happy
 *     responses:
 *       201:
 *         description: Expense created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 expense:
 *                   $ref: '#/components/schemas/Expense'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post('/', authRequired, validateCreateExpense, createExpense);

/**
 * @swagger
 * /api/expenses:
 *   get:
 *     summary: Get user expenses
 *     description: Retrieve user's expenses with optional filtering and pagination
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 12
 *         description: Filter by month (1-12)
 *         example: 1
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *           minimum: 2020
 *           maximum: 2030
 *         description: Filter by year
 *         example: 2024
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *           enum: [Food, Transport, Entertainment, Housing, Health, Shopping, Other]
 *         description: Filter by category
 *         example: Food
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 50
 *         description: Number of expenses to return
 *         example: 20
 *       - in: query
 *         name: skip
 *         schema:
 *           type: integer
 *           minimum: 0
 *           default: 0
 *         description: Number of expenses to skip
 *         example: 0
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           enum: [date, amount, category, created_at]
 *           default: date
 *         description: Field to sort by
 *       - in: query
 *         name: order
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *           default: desc
 *         description: Sort direction
 *     responses:
 *       200:
 *         description: Expenses retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 expenses:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Expense'
 *                 total:
 *                   type: integer
 *                   description: Total number of expenses matching filters (accurate COUNT, independent of page size)
 *                 limit:
 *                   type: integer
 *                   description: Number of expenses returned per page
 *                 skip:
 *                   type: integer
 *                   description: Number of expenses skipped
 *                 hasMore:
 *                   type: boolean
 *                   description: Whether more results exist beyond this page
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/', authRequired, validateListExpenses, getExpenses);

/**
 * @swagger
 * /api/expenses/summary:
 *   get:
 *     summary: Get expense summary
 *     description: Get monthly expense summary with category breakdown
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Expense summary retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 month:
 *                   type: string
 *                   description: Summary month in YYYY-MM format
 *                   example: 2024-01
 *                 total:
 *                   type: number
 *                   format: float
 *                   description: Total expenses for the month
 *                   example: 1250.75
 *                 byCategory:
 *                   type: object
 *                   additionalProperties:
 *                     type: number
 *                   description: Expenses grouped by category
 *                   example:
 *                     Food: 450.25
 *                     Transport: 200.50
 *                     Entertainment: 100.00
 *                 count:
 *                   type: integer
 *                   description: Number of expenses in the month
 *                   example: 25
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/summary', authRequired, getSummary);

/**
 * @swagger
 * /api/expenses/{id}:
 *   get:
 *     summary: Get expense by ID
 *     description: Retrieve a specific expense by its ID
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Expense ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     responses:
 *       200:
 *         description: Expense retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 expense:
 *                   $ref: '#/components/schemas/Expense'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/:id', authRequired, validateExpenseId, getExpense);

/**
 * @swagger
 * /api/expenses/{id}:
 *   put:
 *     summary: Update expense
 *     description: Update an existing expense
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Expense ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               amount:
 *                 type: number
 *                 format: float
 *                 minimum: 0.01
 *                 maximum: 999999.99
 *                 description: New expense amount
 *                 example: 30.00
 *               category:
 *                 type: string
 *                 enum: [Food, Transport, Entertainment, Housing, Health, Shopping, Other]
 *                 description: New expense category
 *                 example: Food
 *               description:
 *                 type: string
 *                 description: New expense description
 *                 example: Updated description
 *               date:
 *                 type: string
 *                 format: date-time
 *                 description: New expense date
 *                 example: 2024-01-15T12:30:00Z
 *               mood:
 *                 type: string
 *                 enum: [happy, sad, stressed, excited, bored, anxious, calm, frustrated]
 *                 description: New user mood
 *                 example: happy
 *     responses:
 *       200:
 *         description: Expense updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 expense:
 *                   $ref: '#/components/schemas/Expense'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.put('/:id', authRequired, validateExpenseId, validateUpdateExpense, updateExpense);

/**
 * @swagger
 * /api/expenses/{id}:
 *   delete:
 *     summary: Delete expense
 *     description: Delete an expense by its ID
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Expense ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     responses:
 *       200:
 *         description: Expense deleted successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Success'
 *             example:
 *               message: Expense deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.delete('/:id', authRequired, validateExpenseId, deleteExpense);

export default router;
