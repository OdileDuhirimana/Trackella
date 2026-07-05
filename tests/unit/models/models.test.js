import { describe, it, expect } from 'vitest';
import { User } from '../../../src/models/User.js';
import { Expense } from '../../../src/models/Expense.js';
import { Budget } from '../../../src/models/Budget.js';
import { Achievement } from '../../../src/models/Achievement.js';

describe('User model', () => {
  const raw = { id: 'u1', email: 'a@b.com', username: 'alice', xp: 250, level: 2, created_at: 't1', updated_at: 't2' };

  it('maps snake_case row fields to camelCase properties', () => {
    const user = new User(raw);
    expect(user).toMatchObject({ id: 'u1', email: 'a@b.com', username: 'alice', xp: 250, level: 2 });
  });

  it('defaults xp/level when absent', () => {
    const user = new User({ id: 'u1', email: 'a@b.com' });
    expect(user.xp).toBe(0);
    expect(user.level).toBe(1);
  });

  it('toJSON/toPublicJSON/toAIJSON expose the expected shapes', () => {
    const user = new User(raw);
    expect(user.toJSON()).toEqual({
      id: 'u1', email: 'a@b.com', username: 'alice', xp: 250, level: 2, createdAt: 't1', updatedAt: 't2'
    });
    expect(user.toPublicJSON()).toEqual({ id: 'u1', username: 'alice', level: 2 });
    expect(user.toAIJSON()).toEqual(user.toJSON());
  });

  it('calculateLevel floors xp/100 with a minimum of 1', () => {
    expect(new User({ id: 'u1', email: 'a', xp: 0 }).calculateLevel()).toBe(1);
    expect(new User({ id: 'u1', email: 'a', xp: 250 }).calculateLevel()).toBe(2);
  });

  it('addXP mutates xp and recalculates level, returning `this` for chaining', () => {
    const user = new User({ id: 'u1', email: 'a', xp: 90 });
    const result = user.addXP(20);
    expect(result).toBe(user);
    expect(user.xp).toBe(110);
    expect(user.level).toBe(1);
  });
});

describe('Expense model', () => {
  const raw = {
    id: 'e1', user_id: 'u1', amount: '42.50', category: 'Food',
    description: 'Lunch', date: '2024-06-15T13:00:00.000Z', mood: 'happy',
    created_at: 't1', updated_at: 't2'
  };

  it('parses amount to a float and date to a Date instance', () => {
    const expense = new Expense(raw);
    expect(expense.amount).toBe(42.5);
    expect(expense.date).toBeInstanceOf(Date);
  });

  it('defaults description to an empty string when absent', () => {
    const expense = new Expense({ ...raw, description: undefined });
    expect(expense.description).toBe('');
  });

  it('toJSON serializes the date as an ISO string', () => {
    const expense = new Expense(raw);
    expect(expense.toJSON().date).toBe(new Date(raw.date).toISOString());
  });

  it('toAIJSON includes derived dayOfWeek/month/year fields', () => {
    const expense = new Expense(raw);
    const json = expense.toAIJSON();
    expect(json.month).toBe(6);
    expect(json.year).toBe(2024);
    expect(typeof json.dayOfWeek).toBe('string');
  });

  it('isWeekend is true for Saturday/Sunday dates', () => {
    const saturday = new Expense({ ...raw, date: '2024-06-15T00:00:00.000Z' }); // a Saturday in UTC
    const wednesday = new Expense({ ...raw, date: '2024-06-12T00:00:00.000Z' });
    expect(saturday.isWeekend()).toBe(true);
    expect(wednesday.isWeekend()).toBe(false);
  });

  it('getSpendingPattern buckets by hour of day', () => {
    expect(new Expense({ ...raw, date: '2024-06-12T08:00:00' }).getSpendingPattern()).toBe('morning');
    expect(new Expense({ ...raw, date: '2024-06-12T14:00:00' }).getSpendingPattern()).toBe('afternoon');
    expect(new Expense({ ...raw, date: '2024-06-12T19:00:00' }).getSpendingPattern()).toBe('evening');
    expect(new Expense({ ...raw, date: '2024-06-12T02:00:00' }).getSpendingPattern()).toBe('night');
  });
});

describe('Budget model', () => {
  const raw = { id: 'b1', user_id: 'u1', category: 'Food', limit_amount: '200.00', month: '2024-06', created_at: 't1', updated_at: 't2' };

  it('parses limitAmount to a float', () => {
    const budget = new Budget(raw);
    expect(budget.limitAmount).toBe(200);
  });

  it('toJSON exposes `limit` (not limitAmount) for API responses', () => {
    const budget = new Budget(raw);
    expect(budget.toJSON().limit).toBe(200);
  });

  describe('calculateStatus', () => {
    it('classifies safe/caution/warning/exceeded at the documented boundaries', () => {
      const budget = new Budget(raw);
      expect(budget.calculateStatus(50).status).toBe('safe');
      expect(budget.calculateStatus(120).status).toBe('caution');
      expect(budget.calculateStatus(160).status).toBe('warning');
      expect(budget.calculateStatus(200).status).toBe('exceeded');
    });

    it('reports isExceeded/isWarning as mutually exclusive flags', () => {
      const budget = new Budget(raw);
      const exceeded = budget.calculateStatus(250);
      expect(exceeded.isExceeded).toBe(true);
      expect(exceeded.isWarning).toBe(false);

      const warning = budget.calculateStatus(180);
      expect(warning.isExceeded).toBe(false);
      expect(warning.isWarning).toBe(true);
    });
  });
});

describe('Achievement model', () => {
  it('toJSON/toAIJSON expose expected fields', () => {
    const achievement = new Achievement({ id: 'a1', user_id: 'u1', badge: 'Saver', description: 'desc', earned_at: 't1' });
    expect(achievement.toJSON()).toEqual({ id: 'a1', userId: 'u1', badge: 'Saver', description: 'desc', earnedAt: 't1' });
    expect(achievement.toAIJSON()).toEqual({ badge: 'Saver', description: 'desc', earnedAt: 't1' });
  });

  it('getRarity classifies named badges as rare and everything else as common', () => {
    expect(new Achievement({ badge: 'Budget Master' }).getRarity()).toBe('rare');
    expect(new Achievement({ badge: 'Consistency Streak' }).getRarity()).toBe('rare');
    expect(new Achievement({ badge: 'Saver' }).getRarity()).toBe('rare');
    expect(new Achievement({ badge: 'First Step' }).getRarity()).toBe('common');
  });
});
