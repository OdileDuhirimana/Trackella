import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app, pool, createTestUser } from './helpers/testDb.js';

afterAll(async () => {
  await pool.end();
});

describe('Auth HTTP flow (real MySQL)', () => {
  it('rejects signup with a weak password before ever touching the database', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .send({ email: `weak-${randomUUID()}@example.test`, password: 'weak' });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Validation failed');
  });

  it('signs up a new user and returns a working access/refresh token pair', async () => {
    const email = `signup-${randomUUID()}@example.test`;
    const response = await request(app)
      .post('/api/auth/signup')
      .send({ email, password: 'Sup3r$ecurePass!', username: 'newuser' });

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe(email);
    expect(response.body.accessToken).toBeTruthy();
    expect(response.body.refreshToken).toBeTruthy();
  });

  it('rejects a duplicate signup with 409', async () => {
    const user = await createTestUser();
    const response = await request(app)
      .post('/api/auth/signup')
      .send({ email: user.email, password: 'AnotherPass1!' });

    expect(response.status).toBe(409);
  });

  it('logs in with correct credentials and rejects incorrect ones', async () => {
    const user = await createTestUser();

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'not-the-password' });
    expect(wrongPassword.status).toBe(401);

    const correct = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: user.password });
    expect(correct.status).toBe(200);
    expect(correct.body.accessToken).toBeTruthy();
  });

  it('rejects protected routes with no token, and accepts them with a valid one', async () => {
    const noToken = await request(app).get('/api/expenses');
    expect(noToken.status).toBe(401);

    const user = await createTestUser();
    const withToken = await request(app)
      .get('/api/expenses')
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(withToken.status).toBe(200);
  });

  it('rejects a request with a garbage bearer token', async () => {
    const response = await request(app)
      .get('/api/expenses')
      .set('Authorization', 'Bearer totally.not.a.jwt');
    expect(response.status).toBe(401);
  });

  it('rotates refresh tokens: the old refresh token cannot be reused after rotation', async () => {
    const user = await createTestUser();

    const rotated = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: user.refreshToken });
    expect(rotated.status).toBe(200);
    expect(rotated.body.accessToken).toBeTruthy();
    expect(rotated.body.refreshToken).not.toBe(user.refreshToken);

    const reuseOldToken = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: user.refreshToken });
    expect(reuseOldToken.status).toBe(401);
  });

  it('logs out and invalidates the refresh token for future use', async () => {
    const user = await createTestUser();

    const logoutResponse = await request(app)
      .post('/api/auth/logout')
      .send({ refreshToken: user.refreshToken });
    expect(logoutResponse.status).toBe(200);

    const refreshAfterLogout = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: user.refreshToken });
    expect(refreshAfterLogout.status).toBe(401);
  });
});
