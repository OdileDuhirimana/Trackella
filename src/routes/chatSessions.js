import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import {
  createSession,
  listSessions,
  getSession,
  postMessage,
  updateSession,
  deleteSession,
  validateSessionId,
  validateCreateSession,
  validatePostMessage,
  validateUpdateSession,
  validateListSessions
} from '../controllers/chatSessionsController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Chat Sessions
 *   description: AI chat session management with persistent conversations
 */

/**
 * @swagger
 * /api/chat/sessions:
 *   post:
 *     summary: Create a new chat session
 *     description: Create a new AI chat session for persistent conversations
 *     tags: [Chat Sessions]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *                 description: Session title (defaults to 'New Chat')
 *                 example: Budget Planning Discussion
 *     responses:
 *       201:
 *         description: Chat session created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 session:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                       description: Session ID
 *                     userId:
 *                       type: string
 *                       format: uuid
 *                       description: User ID
 *                     title:
 *                       type: string
 *                       description: Session title
 *                     createdAt:
 *                       type: string
 *                       format: date-time
 *                       description: Session creation time
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post('/sessions', authRequired, validateCreateSession, createSession);

/**
 * @swagger
 * /api/chat/sessions:
 *   get:
 *     summary: List user chat sessions
 *     description: Get all chat sessions for the authenticated user
 *     tags: [Chat Sessions]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Chat sessions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 sessions:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                         format: uuid
 *                         description: Session ID
 *                       userId:
 *                         type: string
 *                         format: uuid
 *                         description: User ID
 *                       title:
 *                         type: string
 *                         description: Session title
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                         description: Session creation time
 *                       updatedAt:
 *                         type: string
 *                         format: date-time
 *                         description: Last update time
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/sessions', authRequired, validateListSessions, listSessions);

/**
 * @swagger
 * /api/chat/sessions/{id}:
 *   get:
 *     summary: Get chat session with messages
 *     description: Retrieve a specific chat session with its message history
 *     tags: [Chat Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     responses:
 *       200:
 *         description: Chat session retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 session:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                     title:
 *                       type: string
 *                     createdAt:
 *                       type: string
 *                       format: date-time
 *                 messages:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                         format: uuid
 *                       sessionId:
 *                         type: string
 *                         format: uuid
 *                       role:
 *                         type: string
 *                         enum: [user, assistant]
 *                         description: Message sender
 *                       content:
 *                         type: string
 *                         description: Message content
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.get('/sessions/:id', authRequired, validateSessionId, getSession);

/**
 * @swagger
 * /api/chat/sessions/{id}/messages:
 *   post:
 *     summary: Send message in chat session
 *     description: Send a message in a chat session and get AI response with full user context
 *     tags: [Chat Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - content
 *             properties:
 *               content:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 1000
 *                 description: Message content
 *                 example: What is my biggest spending category this month?
 *     responses:
 *       201:
 *         description: Message sent and AI response received
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                     sessionId:
 *                       type: string
 *                       format: uuid
 *                     role:
 *                       type: string
 *                       enum: [user]
 *                     content:
 *                       type: string
 *                     createdAt:
 *                       type: string
 *                       format: date-time
 *                 reply:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                     sessionId:
 *                       type: string
 *                       format: uuid
 *                     role:
 *                       type: string
 *                       enum: [assistant]
 *                     content:
 *                       type: string
 *                       description: AI response with user context
 *                     createdAt:
 *                       type: string
 *                       format: date-time
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post('/sessions/:id/messages', authRequired, validateSessionId, validatePostMessage, postMessage);

/**
 * @swagger
 * /api/chat/sessions/{id}:
 *   patch:
 *     summary: Update chat session
 *     description: Update session title or status
 *     tags: [Chat Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *                 description: New session title
 *                 example: Updated Budget Discussion
 *               status:
 *                 type: string
 *                 enum: [active, closed, archived]
 *                 description: Session status
 *                 example: active
 *     responses:
 *       200:
 *         description: Session updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 session:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                     title:
 *                       type: string
 *                     status:
 *                       type: string
 *                     updatedAt:
 *                       type: string
 *                       format: date-time
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.patch('/sessions/:id', authRequired, validateSessionId, validateUpdateSession, updateSession);

/**
 * @swagger
 * /api/chat/sessions/{id}:
 *   delete:
 *     summary: Delete chat session
 *     description: Delete a chat session and all its messages
 *     tags: [Chat Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *         example: 123e4567-e89b-12d3-a456-426614174000
 *     responses:
 *       204:
 *         description: Session deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.delete('/sessions/:id', authRequired, validateSessionId, deleteSession);

export default router;
