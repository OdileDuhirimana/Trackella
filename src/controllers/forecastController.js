export async function simulateForecast(req, res, next) {
  try {
    const { monthlySaving = 100, months = 6, initialSavings = 0, annualRatePercent = 0 } = req.body || {};
    const m = Math.max(1, Math.floor(months));
    const rMonthly = (Number(annualRatePercent) || 0) / 100 / 12;
    const plan = [];
    let balance = Number(initialSavings) || 0;
    for (let i = 1; i <= m; i++) {
      balance += monthlySaving;
      if (rMonthly > 0) balance *= (1 + rMonthly);
      plan.push({ month: i, balance: Math.round(balance * 100) / 100 });
    }
    res.json({ initialSavings, monthlySaving, months: m, annualRatePercent, projection: plan, finalBalance: plan[plan.length-1]?.balance || balance });
  } catch (e) { next(e); }
}
