import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/auditLogService.js', () => ({
  AuditLogService: { findAll: vi.fn(), countAll: vi.fn(), verifyChainIntegrity: vi.fn() }
}));

const { AuditLogService } = await import('../../../src/services/auditLogService.js');
const { listAuditLogs, verifyAuditLogIntegrity } = await import('../../../src/controllers/adminController.js');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('listAuditLogs (admin)', () => {
  it('forwards userId/action filters and pagination to the service, in parallel', async () => {
    AuditLogService.findAll.mockResolvedValueOnce([{ id: 1 }]);
    AuditLogService.countAll.mockResolvedValueOnce(1);
    const res = mockRes();
    await listAuditLogs(mockReq({ query: { userId: 'u1', action: 'user.login_failure', limit: '10' } }), res, mockNext());

    expect(AuditLogService.findAll).toHaveBeenCalledWith({ limit: 10, skip: 0, userId: 'u1', action: 'user.login_failure' });
    expect(AuditLogService.countAll).toHaveBeenCalledWith({ userId: 'u1', action: 'user.login_failure' });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ auditLogs: [{ id: 1 }], total: 1 }));
  });

  it('forwards errors to next()', async () => {
    AuditLogService.findAll.mockRejectedValueOnce(new Error('db down'));
    AuditLogService.countAll.mockResolvedValueOnce(0);
    const next = mockNext();
    await listAuditLogs(mockReq({ query: {} }), mockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });
});

describe('verifyAuditLogIntegrity (admin)', () => {
  it('returns the chain verification result as-is', async () => {
    AuditLogService.verifyChainIntegrity.mockResolvedValueOnce({ valid: true, brokenAtId: null, checked: 42 });
    const res = mockRes();
    await verifyAuditLogIntegrity(mockReq(), res, mockNext());
    expect(res.json).toHaveBeenCalledWith({ valid: true, brokenAtId: null, checked: 42 });
  });

  it('forwards errors to next()', async () => {
    AuditLogService.verifyChainIntegrity.mockRejectedValueOnce(new Error('db down'));
    const next = mockNext();
    await verifyAuditLogIntegrity(mockReq(), mockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });
});
