import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { chatPost, validateChatQuery } from '../controllers/chatController.js';
import { handleValidationErrors, sanitizeInput, strictRateLimit } from '../middleware/security.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Financial Assistant
 *   description: Rule-based chat assistant that answers questions using the user's own data (deterministic keyword matching, not a machine-learned or generative model)
 */

/**
 * @swagger
 * /api/chat:
 *   post:
 *     summary: Ask the financial assistant a question
 *     description: Returns a templated response, populated with the user's real numbers, selected by keyword-matching the query (e.g. "budget", "spend", "mood"). Not an LLM integration — see docs/ARCHITECTURE.md.
 *     tags: [Financial Assistant]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - query
 *             properties:
 *               query:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 500
 *                 description: User question or request
 *                 example: "What is my biggest spending category this month?"
 *     responses:
 *       200:
 *         description: Assistant response with personalized figures
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 answer:
 *                   type: string
 *                   description: Templated response populated with the user's financial data
 *                   example: "Your biggest spending category this month is Food with $450.25 (36% of your total spending). You've spent $1,250.75 across 25 expenses this month."
 *                 type:
 *                   type: string
 *                   enum: [info, warning, success, insight, general]
 *                   description: Response type indicating the nature of the insight
 *                   example: info
 *                 suggestions:
 *                   type: array
 *                   items:
 *                     type: string
 *                   description: Actionable suggestions based on the analysis
 *                   example: 
 *                     - "Consider setting a monthly food budget of $400"
 *                     - "Track your daily food expenses to identify patterns"
 *                     - "Look for ways to reduce dining out costs"
 *                 timestamp:
 *                   type: string
 *                   format: date-time
 *                   description: Response timestamp
 *                   example: 2024-01-15T12:30:00Z
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 *       500:
 *         description: AI service temporarily unavailable
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *             example:
 *               error: Unable to process your request at this time. Please try again later.
 */
router.post('/', 
  authRequired,
  strictRateLimit,
  sanitizeInput,
  validateChatQuery,
  handleValidationErrors,
  chatPost
);

export default router;
