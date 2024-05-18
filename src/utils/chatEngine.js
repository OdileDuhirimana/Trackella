import { readDB } from './db.js';

function monthKey(date) {
  const d = new Date(date);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
}

function getLastMonthKey() {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth()-1);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
}

function weekRange(now = new Date()) {
  const end = new Date(now);
  const start = new Date(now);
  start.setUTCHours(0,0,0,0);
  start.setUTCDate(now.getUTCDate()-6);
  return { start, end };
}

export async function answerFinanceQuery(userId, query) {
  if (!query || typeof query !== 'string') return { answer: 'Please provide a question.' };
  const q = query.toLowerCase();
  const db = await readDB();
  const userExpenses = db.expenses.filter(e => e.userId === userId);

  // Intent 1: How much did I spend on <category> last month?
  const lastMonth = getLastMonthKey();
  const m = q.match(/how much did i spend on (.+) last month\??/);
  if (m) {
    const cat = m[1].trim();
    const total = userExpenses.filter(e => e.category.toLowerCase() === cat.toLowerCase() && monthKey(e.date) === lastMonth).reduce((s,e)=>s+e.amount,0);
    return { answer: `You spent $${total.toFixed(2)} on ${cat} last month.` };
  }

  // Intent 2: biggest category this week
  if (/biggest category this week/.test(q)) {
    const now = new Date();
    const { start, end } = weekRange(now);
    const weekExp = userExpenses.filter(e => new Date(e.date) >= start && new Date(e.date) <= end);
    const byCat = {};
    for (const e of weekExp) byCat[e.category] = (byCat[e.category]||0)+e.amount;
    const top = Object.entries(byCat).sort((a,b)=>b[1]-a[1])[0];
    if (!top) return { answer: 'No expenses this week yet.' };
    return { answer: `Your biggest category this week is ${top[0]} at $${top[1].toFixed(2)}.` };
  }

  // Intent 3: total this month
  if (/total (this|for this) month/.test(q) || /how much.*this month/.test(q)) {
    const nowKey = monthKey(new Date().toISOString());
    const total = userExpenses.filter(e => monthKey(e.date) === nowKey).reduce((s,e)=>s+e.amount,0);
    return { answer: `So far this month, you've spent $${total.toFixed(2)} in total.` };
  }

  // Fallback: provide a helpful default
  const nowKey = monthKey(new Date().toISOString());
  const total = userExpenses.filter(e => monthKey(e.date) === nowKey).reduce((s,e)=>s+e.amount,0);
  return { answer: `I couldn't parse that yet, but FYI, this month you've spent $${total.toFixed(2)}. Try: \"How much did I spend on Food last month?\"` };
}
