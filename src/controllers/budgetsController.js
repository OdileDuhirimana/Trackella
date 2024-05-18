import { v4 as uuidv4 } from 'uuid';
import { BudgetService, ExpenseService } from '../services/databaseService.js';

function getMonthKey(date) {
  const d = new Date(date);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
}

export async function createBudget(req, res, next) {
  try {
    const { category, limit, month } = req.body;
    if (!category || !limit || !month) return res.status(400).json({ error: 'category, limit, and month required' });
    
    const id = uuidv4();
    const budgetData = {
      id,
      userId: req.user.id,
      category,
      limit: Number(limit),
      month
    };
    
    const budget = await BudgetService.create(budgetData);
    res.status(201).json({ budget });
  } catch (e) { next(e); }
}

export async function getBudgets(req, res, next) {
  try {
    const budgets = await BudgetService.findByUserId(req.user.id);
    res.json({ budgets });
  } catch (e) { next(e); }
}

export async function getBudgetStatus(req, res, next) {
  try {
    const now = new Date();
    const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`;
    
    const status = await BudgetService.getStatus(req.user.id, currentMonth);
    res.json({ month: currentMonth, status });
  } catch (e) { next(e); }
}

export async function predictBudget(req, res, next) {
  try {
    const userExpenses = await ExpenseService.findByUserId(req.user.id);
    const byMonth = new Map();
    for (const e of userExpenses) {
      const key = getMonthKey(e.date);
      byMonth.set(key, (byMonth.get(key)||0)+parseFloat(e.amount));
    }
    const last3 = Array.from(byMonth.entries()).sort((a,b)=>a[0].localeCompare(b[0])).slice(-3).map(x=>x[1]);
    if (last3.length === 0) return res.json({ suggestedBudget: 0, basis: 'no-data' });
    const avg = last3.reduce((s,v)=>s+v,0)/last3.length;
    let trendAdj = 1;
    if (last3.length >= 2) {
      const last = last3[last3.length-1];
      const prev = last3[last3.length-2];
      if (last > prev) trendAdj = 1.05;
      else if (last < prev) trendAdj = 0.95;
    }
    const suggested = Math.round(avg * trendAdj);
    res.json({ suggestedBudget: suggested, basis: 'avg-3-months', monthsConsidered: last3.length, raw: last3 });
  } catch (e) { next(e); }
}
