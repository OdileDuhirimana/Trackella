import { body } from 'express-validator';
import { handleValidationErrors } from '../middleware/security.js';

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
    res.json({ initialSavings, monthlySaving, months: m, annualRatePercent, projection: plan, finalBalance: plan[plan.length - 1]?.balance || balance });
  } catch (e) { next(e); }
}

export const validateForecast = [
  body('monthlySaving')
    .optional()
    .isFloat({ min: 0, max: 1000000 })
    .withMessage('monthlySaving must be between 0 and 1,000,000')
    .toFloat(),
  body('months')
    .optional()
    .isInt({ min: 1, max: 60 })
    .withMessage('months must be between 1 and 60')
    .toInt(),
  body('initialSavings')
    .optional()
    .isFloat({ min: 0, max: 100000000 })
    .withMessage('initialSavings must be between 0 and 100,000,000')
    .toFloat(),
  body('annualRatePercent')
    .optional()
    .isFloat({ min: 0, max: 20 })
    .withMessage('annualRatePercent must be between 0 and 20')
    .toFloat(),
  handleValidationErrors
];
