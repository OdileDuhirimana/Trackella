import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  sanitizeInput,
  handleValidationErrors,
  validatePassword,
  validateEmail,
  validateUsername,
  validateAmount,
  validateCategory,
  validateMood,
  validateDate,
  validateBudgetLimit,
  validateMonth,
  securityHeaders,
  ipWhitelist,
  requestSizeLimit
} from '../../../src/middleware/security.js';

// These exercise the express-validator chains and hand-rolled middleware in
// src/middleware/security.js through a real (but tiny, in-process) Express
// app via supertest — no live database or network required. This is the
// most faithful way to test validator chains, which rely on Express's
// request-parsing pipeline (body-parsing, `req.body` population) rather than
// being pure functions callable in isolation.

function buildApp(middlewareChain) {
  const app = express();
  app.use(express.json());
  app.post('/test', ...middlewareChain, (req, res) => res.json({ ok: true, body: req.body }));
  return app;
}

describe('sanitizeInput', () => {
  it('strips script tags and HTML from string fields in body/query/params', async () => {
    const app = express();
    app.use(express.json());
    app.use(sanitizeInput);
    app.post('/test', (req, res) => res.json({ body: req.body }));

    const response = await request(app)
      .post('/test')
      .send({ description: '<script>alert(1)</script>Hello' });

    expect(response.body.body.description).not.toContain('<script>');
    expect(response.body.body.description).toContain('Hello');
  });

  it('recurses into nested objects', async () => {
    const app = express();
    app.use(express.json());
    app.use(sanitizeInput);
    app.post('/test', (req, res) => res.json({ body: req.body }));

    const response = await request(app)
      .post('/test')
      .send({ nested: { field: '<img src=x onerror=alert(1)>' } });

    expect(response.body.body.nested.field).not.toContain('onerror');
  });
});

describe('validatePassword', () => {
  const app = buildApp([...validatePassword, handleValidationErrors]);

  it('rejects a password missing required character classes', async () => {
    const response = await request(app).post('/test').send({ password: 'alllowercase' });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Validation failed');
  });

  it('accepts a password meeting the complexity policy', async () => {
    const response = await request(app).post('/test').send({ password: 'Str0ng!Pass' });
    expect(response.status).toBe(200);
  });
});

describe('validateEmail', () => {
  const app = buildApp([...validateEmail, handleValidationErrors]);

  it('rejects a malformed email', async () => {
    const response = await request(app).post('/test').send({ email: 'not-an-email' });
    expect(response.status).toBe(400);
  });

  it('normalizes and lowercases a valid email', async () => {
    const response = await request(app).post('/test').send({ email: 'User@Example.com' });
    expect(response.status).toBe(200);
    expect(response.body.body.email).toBe('user@example.com');
  });
});

describe('validateUsername', () => {
  const app = buildApp([...validateUsername, handleValidationErrors]);

  it('rejects usernames with disallowed characters', async () => {
    const response = await request(app).post('/test').send({ username: 'bad name!' });
    expect(response.status).toBe(400);
  });

  it('is optional — an absent username passes', async () => {
    const response = await request(app).post('/test').send({});
    expect(response.status).toBe(200);
  });
});

describe('validateAmount / validateBudgetLimit', () => {
  it('rejects a negative amount', async () => {
    const app = buildApp([...validateAmount, handleValidationErrors]);
    const response = await request(app).post('/test').send({ amount: -5 });
    expect(response.status).toBe(400);
  });

  it('accepts an amount within range and coerces it to a float', async () => {
    const app = buildApp([...validateAmount, handleValidationErrors]);
    const response = await request(app).post('/test').send({ amount: '19.99' });
    expect(response.status).toBe(200);
    expect(response.body.body.amount).toBe(19.99);
  });

  it('rejects a budget limit of 0', async () => {
    const app = buildApp([...validateBudgetLimit, handleValidationErrors]);
    const response = await request(app).post('/test').send({ limit: 0 });
    expect(response.status).toBe(400);
  });
});

describe('validateCategory / validateMood', () => {
  it('rejects a category outside the allow-list', async () => {
    const app = buildApp([...validateCategory, handleValidationErrors]);
    const response = await request(app).post('/test').send({ category: 'NotACategory' });
    expect(response.status).toBe(400);
  });

  it('accepts a category on the allow-list', async () => {
    const app = buildApp([...validateCategory, handleValidationErrors]);
    const response = await request(app).post('/test').send({ category: 'Food' });
    expect(response.status).toBe(200);
  });

  it('rejects a mood outside the allow-list', async () => {
    const app = buildApp([...validateMood, handleValidationErrors]);
    const response = await request(app).post('/test').send({ mood: 'ecstatic' });
    expect(response.status).toBe(400);
  });
});

describe('validateDate', () => {
  const app = buildApp([...validateDate, handleValidationErrors]);

  it('rejects a non-ISO8601 date string', async () => {
    const response = await request(app).post('/test').send({ date: '06/15/2024' });
    expect(response.status).toBe(400);
  });

  it('accepts and coerces a valid ISO8601 date', async () => {
    const response = await request(app).post('/test').send({ date: '2024-06-15' });
    expect(response.status).toBe(200);
  });
});

describe('validateMonth', () => {
  const app = buildApp([...validateMonth, handleValidationErrors]);

  it('rejects a month not in YYYY-MM format', async () => {
    const response = await request(app).post('/test').send({ month: '2024/06' });
    expect(response.status).toBe(400);
  });

  it('accepts a well-formed month string', async () => {
    const response = await request(app).post('/test').send({ month: '2024-06' });
    expect(response.status).toBe(200);
  });
});

describe('handleValidationErrors', () => {
  it('returns field/message/value details for every failed validator', async () => {
    const app = buildApp([...validateEmail, ...validatePassword, handleValidationErrors]);
    const response = await request(app).post('/test').send({ email: 'bad', password: 'short' });
    expect(response.status).toBe(400);
    expect(Array.isArray(response.body.details)).toBe(true);
    expect(response.body.details.length).toBeGreaterThan(0);
    expect(response.body.details[0]).toHaveProperty('field');
    expect(response.body.details[0]).toHaveProperty('message');
  });
});

describe('securityHeaders', () => {
  it('sets the expected hardening headers on every response', async () => {
    const app = express();
    app.use(securityHeaders);
    app.get('/test', (req, res) => res.json({ ok: true }));

    const response = await request(app).get('/test');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
  });
});

describe('ipWhitelist', () => {
  it('allows all requests through when no IP list is configured', async () => {
    const app = express();
    app.get('/test', ipWhitelist([]), (req, res) => res.json({ ok: true }));
    const response = await request(app).get('/test');
    expect(response.status).toBe(200);
  });

  it('rejects requests from an IP not on a configured allow-list', async () => {
    const app = express();
    app.get('/test', ipWhitelist(['10.0.0.1']), (req, res) => res.json({ ok: true }));
    const response = await request(app).get('/test');
    expect(response.status).toBe(403);
  });
});

describe('requestSizeLimit', () => {
  it('rejects a request whose Content-Length exceeds the configured max', async () => {
    const app = express();
    app.use(requestSizeLimit('1mb'));
    app.use(express.json());
    app.post('/test', (req, res) => res.json({ ok: true }));

    const response = await request(app)
      .post('/test')
      .set('Content-Length', String(2 * 1024 * 1024))
      .send({ padding: 'x' });

    expect(response.status).toBe(413);
  });

  it('allows a request within the configured max', async () => {
    const app = express();
    app.use(requestSizeLimit('1mb'));
    app.use(express.json());
    app.post('/test', (req, res) => res.json({ ok: true }));

    const response = await request(app).post('/test').send({ padding: 'x' });
    expect(response.status).toBe(200);
  });
});
