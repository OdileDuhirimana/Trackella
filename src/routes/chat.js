import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { chatPost, validateChatQuery } from '../controllers/chatController.js';
import { handleValidationErrors, sanitizeInput, strictRateLimit } from '../middleware/security.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: AI Chat
 *   description: AI-powered chat with comprehensive user context
 */

/**
 * @swagger
 * /api/chat:
 *   post:
 *     summary: AI Chat with full user context
 *     description: Get AI-powered responses based on comprehensive user data including expenses, budgets, spending patterns, and behavioral insights
 *     tags: [AI Chat]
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
 *         description: AI response with personalized insights
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 answer:
 *                   type: string
 *                   description: AI-generated response based on user's financial data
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
