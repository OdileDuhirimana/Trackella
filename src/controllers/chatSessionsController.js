import { v4 as uuidv4 } from 'uuid';
import { ChatService } from '../services/databaseService.js';
import { AIChatService } from '../services/aiChatService.js';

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
    const sessions = await ChatService.findSessionsByUserId(req.user.id);
    res.json({ sessions });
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
    if (!content || typeof content !== 'string') return res.status(400).json({ error: 'content string required' });
    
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

    // Get AI response using the enhanced AI service
    const aiResponse = await AIChatService.generateResponse(req.user.id, content);
    const botMsg = await ChatService.createMessage({
      id: uuidv4(),
      sessionId: id,
      userId: req.user.id,
      role: 'assistant',
      content: aiResponse.message || aiResponse.error || 'I understand your question. Let me help you with that.'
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
    if (status === 'closed' || status === 'active' || status === 'archived') updateData.status = status;
    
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
    
    res.status(204).end();
  } catch (e) { next(e); }
}
