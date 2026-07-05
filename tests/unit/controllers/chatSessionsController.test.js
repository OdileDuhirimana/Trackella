import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  ChatService: {
    createSession: vi.fn(), findSessionsByUserId: vi.fn(), findSessionById: vi.fn(),
    updateSession: vi.fn(), deleteSession: vi.fn(), createMessage: vi.fn(), findMessagesBySessionId: vi.fn()
  }
}));
vi.mock('../../../src/services/financialAssistantService.js', () => ({
  FinancialAssistantService: { generateResponse: vi.fn() }
}));
vi.mock('../../../src/services/auditLogService.js', () => ({
  AuditLogService: { record: vi.fn() },
  AUDIT_ACTIONS: { CHAT_SESSION_DELETE: 'chat_session.delete' }
}));

const { ChatService } = await import('../../../src/services/databaseService.js');
const { FinancialAssistantService } = await import('../../../src/services/financialAssistantService.js');
const { AuditLogService } = await import('../../../src/services/auditLogService.js');
const {
  createSession, listSessions, getSession, postMessage, updateSession, deleteSession
} = await import('../../../src/controllers/chatSessionsController.js');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createSession', () => {
  it('defaults the title to "New Chat" when none is given', async () => {
    ChatService.createSession.mockImplementation(async (data) => data);
    await createSession(mockReq({ body: {} }), mockRes(), mockNext());
    expect(ChatService.createSession).toHaveBeenCalledWith(expect.objectContaining({ title: 'New Chat' }));
  });
});

describe('listSessions', () => {
  it('forwards sortBy/order to the service', async () => {
    ChatService.findSessionsByUserId.mockResolvedValueOnce([]);
    await listSessions(mockReq({ query: { sortBy: 'title', order: 'asc' } }), mockRes(), mockNext());
    expect(ChatService.findSessionsByUserId).toHaveBeenCalledWith('user-1', { sortBy: 'title', order: 'ASC' });
  });
});

describe('getSession', () => {
  it('returns 404 for a session the user does not own / that does not exist', async () => {
    ChatService.findSessionById.mockResolvedValueOnce(null);
    const res = mockRes();
    await getSession(mockReq({ params: { id: 'missing' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('returns the session with its message history', async () => {
    ChatService.findSessionById.mockResolvedValueOnce({ id: 's1' });
    ChatService.findMessagesBySessionId.mockResolvedValueOnce([{ id: 'm1' }]);
    const res = mockRes();
    await getSession(mockReq({ params: { id: 's1' } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith({ session: { id: 's1' }, messages: [{ id: 'm1' }] });
  });
});

describe('postMessage', () => {
  it('returns 404 when the session does not exist', async () => {
    ChatService.findSessionById.mockResolvedValueOnce(null);
    const res = mockRes();
    await postMessage(mockReq({ params: { id: 'missing' }, body: { content: 'hi' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('stores both the user message and the assistant reply, and renames a default-titled session', async () => {
    ChatService.findSessionById.mockResolvedValueOnce({ id: 's1', title: 'New Chat' });
    ChatService.createMessage
      .mockResolvedValueOnce({ id: 'm1', role: 'user' })
      .mockResolvedValueOnce({ id: 'm2', role: 'assistant' });
    FinancialAssistantService.generateResponse.mockResolvedValueOnce({ message: 'Here is your answer' });

    const res = mockRes();
    await postMessage(mockReq({ params: { id: 's1' }, body: { content: 'How much did I spend?' } }), res, mockNext());

    expect(ChatService.updateSession).toHaveBeenCalledWith('s1', 'user-1', { title: 'How much did I spend?' });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ message: { id: 'm1', role: 'user' }, reply: { id: 'm2', role: 'assistant' } });
  });

  it('does not rename a session that already has a custom title', async () => {
    ChatService.findSessionById.mockResolvedValueOnce({ id: 's1', title: 'Budget planning' });
    ChatService.createMessage.mockResolvedValue({ id: 'm1' });
    FinancialAssistantService.generateResponse.mockResolvedValueOnce({ message: 'ok' });
    await postMessage(mockReq({ params: { id: 's1' }, body: { content: 'hello' } }), mockRes(), mockNext());
    expect(ChatService.updateSession).not.toHaveBeenCalled();
  });

  it('falls back to the assistant error string when generateResponse could not answer', async () => {
    ChatService.findSessionById.mockResolvedValueOnce({ id: 's1', title: 'Chat' });
    ChatService.createMessage.mockResolvedValue({ id: 'm1' });
    FinancialAssistantService.generateResponse.mockResolvedValueOnce({ error: 'could not process' });
    await postMessage(mockReq({ params: { id: 's1' }, body: { content: 'hello' } }), mockRes(), mockNext());
    expect(ChatService.createMessage).toHaveBeenLastCalledWith(expect.objectContaining({ content: 'could not process', role: 'assistant' }));
  });
});

describe('updateSession', () => {
  it('ignores an invalid status value while still applying a valid title update', async () => {
    ChatService.updateSession.mockResolvedValueOnce({ id: 's1', title: 'New title' });
    await updateSession(mockReq({ params: { id: 's1' }, body: { title: 'New title', status: 'not-a-status' } }), mockRes(), mockNext());
    expect(ChatService.updateSession).toHaveBeenCalledWith('s1', 'user-1', { title: 'New title' });
  });
});

describe('deleteSession', () => {
  it('audits successful deletions and responds 204', async () => {
    ChatService.deleteSession.mockResolvedValueOnce(true);
    const res = mockRes();
    await deleteSession(mockReq({ params: { id: 's1' } }), res, mockNext());
    expect(AuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'chat_session.delete' }));
    expect(res.status).toHaveBeenCalledWith(204);
  });
});
