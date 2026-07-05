import { FinancialAssistantService } from '../services/financialAssistantService.js';
import { body } from 'express-validator';

export const validateChatQuery = [
  body('query')
    .isString()
    .isLength({ min: 1, max: 500 })
    .withMessage('Query must be between 1 and 500 characters')
    .trim()
    .escape()
];

export async function chatPost(req, res, next) {
  try {
    const { query } = req.body;

    // Get comprehensive user context and generate a rule-based response.
    // This is deterministic keyword matching, not an LLM call — see
    // FinancialAssistantService's class-level comment for details.
    const response = await FinancialAssistantService.generateResponse(req.user.id, query);
    
    res.json({
      answer: response.message || response.error || 'I understand your question. Let me help you with that.',
      type: response.type || 'info',
      suggestions: response.suggestions || [],
      timestamp: new Date().toISOString()
    });
  } catch (e) { 
    console.error('Chat error:', e);
    res.status(500).json({ 
      error: 'Unable to process your request at this time. Please try again later.' 
    });
  }
}
