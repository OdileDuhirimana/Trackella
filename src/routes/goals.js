import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import {
  createGoal,
  listGoals,
  getGoal,
  updateGoal,
  contributeToGoal,
  deleteGoal,
  getGoalsSummary,
  validateCreateGoal,
  validateGoalId,
  validateListGoals,
  validateUpdateGoal,
  validateContribution
} from '../controllers/goalsController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Savings Goals
 *   description: Set and track long-term savings goals with progress updates
 */

router.post('/', authRequired, validateCreateGoal, createGoal);
router.get('/', authRequired, validateListGoals, listGoals);
router.get('/summary', authRequired, getGoalsSummary);
router.get('/:id', authRequired, validateGoalId, getGoal);
router.patch('/:id', authRequired, validateGoalId, validateUpdateGoal, updateGoal);
router.post('/:id/contribute', authRequired, validateGoalId, validateContribution, contributeToGoal);
router.delete('/:id', authRequired, validateGoalId, deleteGoal);

export default router;
