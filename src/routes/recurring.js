import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import {
  createRecurringExpense,
  listRecurringExpenses,
  getRecurringExpense,
  updateRecurringExpense,
  deleteRecurringExpense,
  processDueRecurringExpenses,
  validateCreateRecurring,
  validateRecurringId,
  validateListRecurring,
  validateUpdateRecurring
} from '../controllers/recurringController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Recurring Expenses
 *   description: Automate scheduled expense creation
 */
/**
 * @swagger
 * /api/recurring:
 *   post:
 *     summary: Create recurring expense rule
 *     tags: [Recurring Expenses]
 *     security:
 *       - bearerAuth: []
 *   get:
 *     summary: List recurring expense rules
 *     tags: [Recurring Expenses]
 *     security:
 *       - bearerAuth: []
 */
router.post('/', authRequired, validateCreateRecurring, createRecurringExpense);
router.get('/', authRequired, validateListRecurring, listRecurringExpenses);

/**
 * @swagger
 * /api/recurring/process-due:
 *   post:
 *     summary: Process due recurring expenses
 *     tags: [Recurring Expenses]
 *     security:
 *       - bearerAuth: []
 */
router.post('/process-due', authRequired, processDueRecurringExpenses);

/**
 * @swagger
 * /api/recurring/{id}:
 *   get:
 *     summary: Get recurring expense rule by ID
 *     tags: [Recurring Expenses]
 *     security:
 *       - bearerAuth: []
 *   patch:
 *     summary: Update recurring expense rule
 *     tags: [Recurring Expenses]
 *     security:
 *       - bearerAuth: []
 *   delete:
 *     summary: Delete recurring expense rule
 *     tags: [Recurring Expenses]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id', authRequired, validateRecurringId, getRecurringExpense);
router.patch('/:id', authRequired, validateRecurringId, validateUpdateRecurring, updateRecurringExpense);
router.delete('/:id', authRequired, validateRecurringId, deleteRecurringExpense);

export default router;
