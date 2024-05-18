import { ExpenseService } from '../services/databaseService.js';

export async function getAnalytics(req, res, next) {
  try {
    const userExpenses = await ExpenseService.findByUserId(req.user.id);
    const byMood = {};
    for (const e of userExpenses) {
      const mood = (e.mood || 'unknown').toLowerCase();
      byMood[mood] = byMood[mood] || { count: 0, total: 0 };
      byMood[mood].count += 1;
      byMood[mood].total += parseFloat(e.amount);
    }
    const moodAvg = Object.entries(byMood).map(([m, v]) => ({ mood: m, avg: v.count? v.total/v.count : 0, total: v.total, count: v.count }));
    moodAvg.sort((a,b)=>b.avg-a.avg);
    const insight = moodAvg.length ? `You tend to spend more when you're ${moodAvg[0].mood}.` : 'No mood data yet.';
    res.json({ byMood, insight });
  } catch (e) { next(e); }
}
