import { v4 as uuidv4 } from 'uuid';
import { ExpenseService } from '../services/databaseService.js';

function autoCategory(description = '') {
  const d = description.toLowerCase();
  if (/uber|lyft|taxi|ride|bus|train/.test(d)) return 'Transport';
  if (/netflix|spotify|subscription|prime|hulu|game/.test(d)) return 'Entertainment';
  if (/mcdonald|kfc|burger|restaurant|takeout|food|pizza|coffee|starbucks|grocery|market/.test(d)) return 'Food';
  if (/rent|mortgage|utility|electric|water|gas/.test(d)) return 'Housing';
  if (/gym|health|doctor|pharmacy/.test(d)) return 'Health';
  if (/clothes|shoe|apparel|fashion/.test(d)) return 'Shopping';
  return 'Other';
}

export async function createExpense(req, res, next) {
  try {
    const { amount, category, description, date, mood } = req.body;
    const amt = Number(amount);
    if (!amount || isNaN(amt) || amt <= 0) return res.status(400).json({ error: 'Valid amount required' });
    const expenseDate = date ? new Date(date) : new Date();
    if (Number.isNaN(expenseDate.getTime())) return res.status(400).json({ error: 'Valid date required' });
    
    const id = uuidv4();
    const expenseData = {
      id,
      userId: req.user.id,
      amount: amt,
      category: category || autoCategory(description),
      description: description || '',
      date: expenseDate,
      mood: mood || null
    };
    
    const expense = await ExpenseService.create(expenseData);
    res.status(201).json({ expense });
  } catch (e) { next(e); }
}

export async function getExpenses(req, res, next) {
  try {
    const { month, year, category, limit = 50, skip = 0 } = req.query;
    
    const options = {
      month: month ? parseInt(month) : null,
      year: year ? parseInt(year) : null,
      category,
      limit: parseInt(limit),
      skip: parseInt(skip)
    };
    
    const expenses = await ExpenseService.findByUserId(req.user.id, options);
    
    // Get total count for pagination
    const allExpenses = await ExpenseService.findByUserId(req.user.id, { month: options.month, year: options.year, category: options.category });
    const total = allExpenses.length;
    
    res.json({ expenses, total, limit: parseInt(limit), skip: parseInt(skip) });
  } catch (e) { next(e); }
}

export async function getExpense(req, res, next) {
  try {
    const { id } = req.params;
    const expense = await ExpenseService.findById(id, req.user.id);
    if (!expense) return res.status(404).json({ error: 'Expense not found' });
    res.json({ expense });
  } catch (e) { next(e); }
}

export async function updateExpense(req, res, next) {
  try {
    const { id } = req.params;
    const { amount, category, description, date, mood } = req.body;
    
    const amt = Number(amount);
    if (amount && (isNaN(amt) || amt <= 0)) return res.status(400).json({ error: 'Valid amount required' });
    
    const updateData = {};
    if (amount !== undefined) updateData.amount = amt;
    if (category !== undefined) updateData.category = category;
    if (description !== undefined) updateData.description = description;
    if (date !== undefined) {
      const normalizedDate = new Date(date);
      if (Number.isNaN(normalizedDate.getTime())) return res.status(400).json({ error: 'Valid date required' });
      updateData.date = normalizedDate;
    }
    if (mood !== undefined) updateData.mood = mood;
    
    const expense = await ExpenseService.update(id, req.user.id, updateData);
    if (!expense) return res.status(404).json({ error: 'Expense not found' });
    
    res.json({ expense });
  } catch (e) { next(e); }
}

export async function deleteExpense(req, res, next) {
  try {
    const { id } = req.params;
    const deleted = await ExpenseService.delete(id, req.user.id);
    if (!deleted) return res.status(404).json({ error: 'Expense not found' });
    
    res.json({ message: 'Expense deleted successfully' });
  } catch (e) { next(e); }
}

export async function getSummary(req, res, next) {
  try {
    const now = new Date();
    const month = now.getUTCMonth() + 1;
    const year = now.getUTCFullYear();
    
    const summary = await ExpenseService.getSummary(req.user.id, month, year);
    res.json(summary);
  } catch (e) { next(e); }
}
