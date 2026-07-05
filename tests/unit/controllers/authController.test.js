import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('bcryptjs', () => ({
  default: { hash: vi.fn(async () => 'hashed-password'), compare: vi.fn() }
}));
vi.mock('../../../src/services/databaseService.js', () => ({
  UserService: { create: vi.fn(), findByEmail: vi.fn(), findById: vi.fn() },
  TokenService: { create: vi.fn(), findByToken: vi.fn(), deleteByToken: vi.fn() }
}));
vi.mock('../../../src/middleware/auth.js', () => ({
  signToken: vi.fn(() => 'signed-token'),
  verifyToken: vi.fn()
}));
vi.mock('../../../src/services/auditLogService.js', () => ({
  AuditLogService: { record: vi.fn() },
  AUDIT_ACTIONS: {
    SIGNUP: 'user.signup', LOGIN_SUCCESS: 'user.login_success', LOGIN_FAILURE: 'user.login_failure',
    LOGOUT: 'user.logout', TOKEN_REFRESH: 'user.token_refresh'
  }
}));

const bcrypt = (await import('bcryptjs')).default;
const { UserService, TokenService } = await import('../../../src/services/databaseService.js');
const { signToken, verifyToken } = await import('../../../src/middleware/auth.js');
const { AuditLogService } = await import('../../../src/services/auditLogService.js');
const { signup, login, refreshToken, logout } = await import('../../../src/controllers/authController.js');

beforeEach(() => {
  vi.clearAllMocks();
  signToken.mockReturnValue('signed-token');
});

describe('signup', () => {
  it('rejects when email or password is missing', async () => {
    const res = mockRes();
    await signup(mockReq({ body: { email: 'a@b.com' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(UserService.create).not.toHaveBeenCalled();
  });

  it('rejects a duplicate email with 409 without creating a user', async () => {
    UserService.findByEmail.mockResolvedValueOnce({ id: 'existing' });
    const res = mockRes();
    await signup(mockReq({ body: { email: 'a@b.com', password: 'Secret123!' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(409);
    expect(UserService.create).not.toHaveBeenCalled();
  });

  it('hashes the password, creates the user, and issues both tokens', async () => {
    UserService.findByEmail.mockResolvedValueOnce(null);
    UserService.create.mockResolvedValueOnce({ id: 'u1', email: 'a@b.com', username: 'a' });
    const res = mockRes();
    await signup(mockReq({ body: { email: 'a@b.com', password: 'Secret123!' } }), res, mockNext());

    expect(bcrypt.hash).toHaveBeenCalledWith('Secret123!', 10);
    expect(TokenService.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', token: 'signed-token' }));
    expect(AuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'user.signup' }));
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'signed-token', refreshToken: 'signed-token' }));
  });

  it('derives a default username from the email local-part when none is given', async () => {
    UserService.findByEmail.mockResolvedValueOnce(null);
    UserService.create.mockImplementation(async (data) => data);
    await signup(mockReq({ body: { email: 'jane.doe@example.com', password: 'Secret123!' } }), mockRes(), mockNext());
    expect(UserService.create).toHaveBeenCalledWith(expect.objectContaining({ username: 'jane.doe' }));
  });
});

describe('login', () => {
  it('records a fingerprinted audit failure and returns 401 for a nonexistent email (no PII stored)', async () => {
    UserService.findByEmail.mockResolvedValueOnce(null);
    const res = mockRes();
    await login(mockReq({ body: { email: 'ghost@b.com', password: 'x' } }), res, mockNext());

    expect(res.status).toHaveBeenCalledWith(401);
    const auditCall = AuditLogService.record.mock.calls[0][0];
    expect(auditCall.action).toBe('user.login_failure');
    expect(auditCall.metadata.emailFingerprint).toMatch(/^[a-f0-9]{16}$/);
    expect(JSON.stringify(auditCall)).not.toContain('ghost@b.com');
  });

  it('returns 401 for a wrong password without leaking whether the email existed', async () => {
    UserService.findByEmail.mockResolvedValueOnce({ id: 'u1', password_hash: 'hashed', email: 'a@b.com' });
    bcrypt.compare.mockResolvedValueOnce(false);
    const res = mockRes();
    await login(mockReq({ body: { email: 'a@b.com', password: 'wrong' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid credentials' });
  });

  it('issues tokens and logs success on valid credentials', async () => {
    UserService.findByEmail.mockResolvedValueOnce({ id: 'u1', password_hash: 'hashed', email: 'a@b.com', username: 'a' });
    bcrypt.compare.mockResolvedValueOnce(true);
    const res = mockRes();
    await login(mockReq({ body: { email: 'a@b.com', password: 'right' } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'signed-token' }));
    expect(AuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'user.login_success' }));
  });
});

describe('refreshToken', () => {
  it('rejects a non-refresh token type', async () => {
    verifyToken.mockReturnValueOnce({ id: 'u1', type: 'access' });
    const res = mockRes();
    await refreshToken(mockReq({ body: { refreshToken: 'tok' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('rejects when the token is not found in storage (already used/revoked)', async () => {
    verifyToken.mockReturnValueOnce({ id: 'u1', type: 'refresh' });
    TokenService.findByToken.mockResolvedValueOnce(null);
    const res = mockRes();
    await refreshToken(mockReq({ body: { refreshToken: 'tok' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('rejects when the stored token belongs to a different user than the JWT claims', async () => {
    verifyToken.mockReturnValueOnce({ id: 'u1', type: 'refresh' });
    TokenService.findByToken.mockResolvedValueOnce({ user_id: 'someone-else' });
    const res = mockRes();
    await refreshToken(mockReq({ body: { refreshToken: 'tok' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Refresh token does not match user' });
  });

  it('rotates tokens on success: deletes the old one and issues a new pair', async () => {
    verifyToken.mockReturnValueOnce({ id: 'u1', type: 'refresh' });
    TokenService.findByToken.mockResolvedValueOnce({ user_id: 'u1' });
    UserService.findById.mockResolvedValueOnce({ id: 'u1', email: 'a@b.com' });
    const res = mockRes();
    await refreshToken(mockReq({ body: { refreshToken: 'old-tok' } }), res, mockNext());

    expect(TokenService.deleteByToken).toHaveBeenCalledWith('old-tok');
    expect(TokenService.create).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith({ accessToken: 'signed-token', refreshToken: 'signed-token' });
  });

  it('propagates jwt verification errors (e.g. expired token) to next()', async () => {
    verifyToken.mockImplementationOnce(() => { throw new Error('jwt expired'); });
    const next = mockNext();
    await refreshToken(mockReq({ body: { refreshToken: 'expired' } }), mockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });
});

describe('logout', () => {
  it('deletes the token and logs out even if the token record was already gone', async () => {
    TokenService.findByToken.mockResolvedValueOnce(null);
    const res = mockRes();
    await logout(mockReq({ body: { refreshToken: 'tok' } }), res, mockNext());
    expect(TokenService.deleteByToken).toHaveBeenCalledWith('tok');
    expect(res.json).toHaveBeenCalledWith({ message: 'Logged out successfully' });
  });

  it('requires a refreshToken in the body', async () => {
    const res = mockRes();
    await logout(mockReq({ body: {} }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(400);
  });
});
