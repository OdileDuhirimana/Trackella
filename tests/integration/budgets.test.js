import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import { app, pool, createTestUser, authHeader } from './helpers/testDb.js';

let user;
let currentMonth;

beforeAll(async () => {
  user = await createTestUser();
  const now = new Date();
  currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
});

afterAll(async () => {
  await pool.end();
});

describe('Budgets HTTP flow (real MySQL)', () => {
  it('rejects an invalid month format', async () => {
    const response = await request(app)
      .post('/api/budgets')
      .set(authHeader(user.accessToken))
      .send({ category: 'Food', limit: 200, month: '06-2024' });
    expect(response.status).toBe(400);
  });

  it('creates a budget and enforces the unique (user, category, month) constraint at the DB layer', async () => {
    const create = await request(app)
      .post('/api/budgets')
      .set(authHeader(user.accessToken))
      .send({ category: 'Food', limit: 200, month: currentMonth });
    expect(create.status).toBe(201);

    // A second budget for the same user/category/month violates the unique
    // key defined in the schema (001_initial_schema.migration.js) — this
    // proves the DB constraint is real, not just documented.
    const duplicate = await request(app)
      .post('/api/budgets')
      .set(authHeader(user.accessToken))
      .send({ category: 'Food', limit: 300, month: currentMonth });
    expect(duplicate.status).toBe(500);
  });

  it('lists budgets sorted by the requested field', async () => {
    await request(app).post('/api/budgets').set(authHeader(user.accessToken)).send({ category: 'Transport', limit: 50, month: currentMonth });

    const response = await request(app)
      .get('/api/budgets?sortBy=limit_amount&order=asc')
      .set(authHeader(user.accessToken));

    expect(response.status).toBe(200);
    const amounts = response.body.budgets.map((b) => Number(b.limit_amount));
    const sorted = [...amounts].sort((a, b) => a - b);
    expect(amounts).toEqual(sorted);
  });

  it('computes budget status against real expenses for the current month', async () => {
    await request(app)
      .post('/api/expenses')
      .set(authHeader(user.accessToken))
      .send({ amount: 190, category: 'Food', description: 'groceries' });

    const response = await request(app).get('/api/budgets/status').set(authHeader(user.accessToken));
    expect(response.status).toBe(200);
    const foodStatus = response.body.status.find((s) => s.budget.category === 'Food');
    expect(foodStatus).toBeTruthy();
    expect(foodStatus.alert).toBe('warning');
  });

  it('returns a data-driven suggestion from predictBudget', async () => {
    const response = await request(app).get('/api/budgets/predict').set(authHeader(user.accessToken));
    expect(response.status).toBe(200);
    expect(typeof response.body.suggestedBudget).toBe('number');
  });
});
