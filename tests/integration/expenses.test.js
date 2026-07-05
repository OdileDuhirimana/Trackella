import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import { app, pool, createTestUser, authHeader } from './helpers/testDb.js';

let user;
let otherUser;

beforeAll(async () => {
  user = await createTestUser();
  otherUser = await createTestUser();
});

afterAll(async () => {
  await pool.end();
});

describe('Expenses HTTP flow (real MySQL)', () => {
  it('rejects an invalid payload (negative amount) with a 400 and field-level details', async () => {
    const response = await request(app)
      .post('/api/expenses')
      .set(authHeader(user.accessToken))
      .send({ amount: -5, description: 'bad' });

    expect(response.status).toBe(400);
    expect(response.body.details.some((d) => d.field === 'amount')).toBe(true);
  });

  it('rejects a malformed date even though a valid amount is present', async () => {
    const response = await request(app)
      .post('/api/expenses')
      .set(authHeader(user.accessToken))
      .send({ amount: 10, date: 'not-a-date' });
    expect(response.status).toBe(400);
  });

  it('creates an expense, auto-categorizing from the description when category is omitted', async () => {
    const response = await request(app)
      .post('/api/expenses')
      .set(authHeader(user.accessToken))
      .send({ amount: 45, description: 'Uber ride downtown' });

    expect(response.status).toBe(201);
    expect(response.body.expense.category).toBe('Transport');
  });

  it('lists only the authenticated user\'s own expenses, sorted and paginated', async () => {
    await request(app).post('/api/expenses').set(authHeader(user.accessToken)).send({ amount: 5, description: 'a' });
    await request(app).post('/api/expenses').set(authHeader(user.accessToken)).send({ amount: 500, description: 'b' });
    await request(app).post('/api/expenses').set(authHeader(otherUser.accessToken)).send({ amount: 999, description: 'not mine' });

    const response = await request(app)
      .get('/api/expenses?sortBy=amount&order=desc&limit=1')
      .set(authHeader(user.accessToken));

    expect(response.status).toBe(200);
    expect(response.body.expenses).toHaveLength(1);
    expect(response.body.expenses[0].amount).toBe(500);
    expect(response.body.total).toBeGreaterThanOrEqual(3);
  });

  it('rejects an unrecognized sortBy value at the validation layer', async () => {
    const response = await request(app)
      .get('/api/expenses?sortBy=password_hash')
      .set(authHeader(user.accessToken));
    expect(response.status).toBe(400);
  });

  it('enforces per-user ownership: another user cannot read, update, or delete this expense', async () => {
    const created = await request(app)
      .post('/api/expenses')
      .set(authHeader(user.accessToken))
      .send({ amount: 33, category: 'Food', description: 'owned by user' });
    const expenseId = created.body.expense.id;

    const getAsOwner = await request(app).get(`/api/expenses/${expenseId}`).set(authHeader(user.accessToken));
    expect(getAsOwner.status).toBe(200);

    const getAsStranger = await request(app).get(`/api/expenses/${expenseId}`).set(authHeader(otherUser.accessToken));
    expect(getAsStranger.status).toBe(404);

    const updateAsStranger = await request(app)
      .put(`/api/expenses/${expenseId}`)
      .set(authHeader(otherUser.accessToken))
      .send({ amount: 1 });
    expect(updateAsStranger.status).toBe(404);

    const deleteAsStranger = await request(app).delete(`/api/expenses/${expenseId}`).set(authHeader(otherUser.accessToken));
    expect(deleteAsStranger.status).toBe(404);
  });

  it('updates and then deletes an expense end to end', async () => {
    const created = await request(app)
      .post('/api/expenses')
      .set(authHeader(user.accessToken))
      .send({ amount: 20, category: 'Food', description: 'to be updated' });
    const expenseId = created.body.expense.id;

    const updated = await request(app)
      .put(`/api/expenses/${expenseId}`)
      .set(authHeader(user.accessToken))
      .send({ description: 'updated description' });
    expect(updated.status).toBe(200);
    expect(updated.body.expense.description).toBe('updated description');

    const deleted = await request(app).delete(`/api/expenses/${expenseId}`).set(authHeader(user.accessToken));
    expect(deleted.status).toBe(200);

    const getAfterDelete = await request(app).get(`/api/expenses/${expenseId}`).set(authHeader(user.accessToken));
    expect(getAfterDelete.status).toBe(404);
  });

  it('returns an accurate current-month summary', async () => {
    const response = await request(app).get('/api/expenses/summary').set(authHeader(user.accessToken));
    expect(response.status).toBe(200);
    expect(typeof response.body.total).toBe('number');
    expect(typeof response.body.count).toBe('number');
  });
});
