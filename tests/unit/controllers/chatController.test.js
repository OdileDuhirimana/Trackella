import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/financialAssistantService.js', () => ({
  FinancialAssistantService: { generateResponse: vi.fn() }
}));

const { FinancialAssistantService } = await import('../../../src/services/financialAssistantService.js');
const { chatPost } = await import('../../../src/controllers/chatController.js');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('chatPost', () => {
  it('returns the assistant message, type, and suggestions on success', async () => {
    FinancialAssistantService.generateResponse.mockResolvedValueOnce({
      message: 'You spent $100', type: 'info', suggestions: ['track more']
    });
    const res = mockRes();
    await chatPost(mockReq({ body: { query: 'how much did I spend?' } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      answer: 'You spent $100', type: 'info', suggestions: ['track more']
    }));
  });

  it('falls back to the assistant error string as the answer when generation fails internally', async () => {
    FinancialAssistantService.generateResponse.mockResolvedValueOnce({ error: 'try again later' });
    const res = mockRes();
    await chatPost(mockReq({ body: { query: 'hello' } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ answer: 'try again later' }));
  });

  it('responds with 500 directly (not next()) when an unexpected error is thrown', async () => {
    FinancialAssistantService.generateResponse.mockRejectedValueOnce(new Error('unexpected'));
    const res = mockRes();
    const next = mockNext();
    await chatPost(mockReq({ body: { query: 'hello' } }), res, next);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
  });
});
