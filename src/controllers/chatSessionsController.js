import { v4 as uuidv4 } from 'uuid';
import { body, param, query } from 'express-validator';
import { ChatService } from '../services/databaseService.js';
import { FinancialAssistantService } from '../services/financialAssistantService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { CHAT_SESSION_STATUSES } from '../shared/constants.js';
import { parsePagination, parseSort, buildPageMeta } from '../shared/pagination.js';
import { AuditLogService, AUDIT_ACTIONS } from '../services/auditLogService.js';

const CHAT_SESSION_SORT_FIELDS = ['created_at', 'updated_at', 'title', 'status'];

export async function createSession(req, res, next) {
  try {
    const { title } = req.body || {};
    const id = uuidv4();
    const sessionData = {
      id,
      userId: req.user.id,
      title: title || 'New Chat'
    };

    const session = await ChatService.createSession(sessionData);
    res.status(201).json({ session });
  } catch (e) { next(e); }
}

export async function listSessions(req, res, next) {
  try {
    const { limit, skip } = parsePagination(req.query);
    const { sortBy, order } = parseSort(req.query, CHAT_SESSION_SORT_FIELDS, 'created_at', 'desc');
    const sessions = await ChatService.findSessionsByUserId(req.user.id, { sortBy, order });
    const page = sessions.slice(skip, skip + limit);
    res.json({ sessions: page, ...buildPageMeta(sessions.length, limit, skip) });
  } catch (e) { next(e); }
}

export async function getSession(req, res, next) {
  try {
    const { id } = req.params;
    const session = await ChatService.findSessionById(id, req.user.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    const messages = await ChatService.findMessagesBySessionId(id, req.user.id);
    res.json({ session, messages });
  } catch (e) { next(e); }
}

export async function postMessage(req, res, next) {
  try {
    const { id } = req.params;
    const { content } = req.body || {};

    const session = await ChatService.findSessionById(id, req.user.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    // Create user message
    const userMsg = await ChatService.createMessage({
      id: uuidv4(),
      sessionId: id,
      userId: req.user.id,
      role: 'user',
      content
    });

    // Get a rule-based response from the financial assistant (keyword
    // matching against the user's own data — not an LLM call).
    const assistantResponse = await FinancialAssistantService.generateResponse(req.user.id, content);
    const botMsg = await ChatService.createMessage({
      id: uuidv4(),
      sessionId: id,
      userId: req.user.id,
      role: 'assistant',
      content: assistantResponse.message || assistantResponse.error || 'I understand your question. Let me help you with that.'
    });

    // Update session title if it's still the default
    if (!session.title || session.title === 'New Chat') {
      await ChatService.updateSession(id, req.user.id, { title: content.slice(0, 40) });
    }

    res.status(201).json({ message: userMsg, reply: botMsg });
  } catch (e) { next(e); }
}

export async function updateSession(req, res, next) {
  try {
    const { id } = req.params;
    const { title, status } = req.body || {};

    const updateData = {};
    if (typeof title === 'string' && title.trim()) updateData.title = title.trim();
    if (CHAT_SESSION_STATUSES.includes(status)) updateData.status = status;

    const session = await ChatService.updateSession(id, req.user.id, updateData);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    res.json({ session });
  } catch (e) { next(e); }
}

export async function deleteSession(req, res, next) {
  try {
    const { id } = req.params;
    const deleted = await ChatService.deleteSession(id, req.user.id);
    if (!deleted) return res.status(404).json({ error: 'Session not found' });

    await AuditLogService.record({
      userId: req.user.id,
      action: AUDIT_ACTIONS.CHAT_SESSION_DELETE,
      targetId: id,
      requestId: req.requestId,
      ipAddress: req.ip
    });

    res.status(204).end();
  } catch (e) { next(e); }
}

export const validateSessionId = [
  param('id').isUUID().withMessage('Session id must be a valid UUID'),
  handleValidationErrors
];

export const validateListSessions = [
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
  query('skip').optional().isInt({ min: 0 }).withMessage('skip must be a non-negative integer'),
  query('sortBy').optional().isIn(CHAT_SESSION_SORT_FIELDS).withMessage(`sortBy must be one of: ${CHAT_SESSION_SORT_FIELDS.join(', ')}`),
  query('order').optional().isIn(['asc', 'desc']).withMessage('order must be asc or desc'),
  handleValidationErrors
];

export const validateCreateSession = [
  body('title')
    .optional()
    .isString()
    .isLength({ min: 1, max: 255 })
    .withMessage('Title must be between 1 and 255 characters')
    .trim(),
  handleValidationErrors
];

export const validatePostMessage = [
  body('content')
    .isString()
    .isLength({ min: 1, max: 1000 })
    .withMessage('content must be a string between 1 and 1000 characters')
    .trim(),
  handleValidationErrors
];

export const validateUpdateSession = [
  body('title')
    .optional()
    .isString()
    .isLength({ min: 1, max: 255 })
    .withMessage('Title must be between 1 and 255 characters')
    .trim(),
  body('status')
    .optional()
    .isIn(CHAT_SESSION_STATUSES)
    .withMessage(`status must be one of: ${CHAT_SESSION_STATUSES.join(', ')}`),
  handleValidationErrors
];
