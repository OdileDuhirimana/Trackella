import { describe, it, expect } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';
import { simulateForecast } from '../../../src/controllers/forecastController.js';

describe('simulateForecast', () => {
  it('applies sensible defaults when the body is empty', async () => {
    const res = mockRes();
    await simulateForecast(mockReq({ body: {} }), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.months).toBe(6);
    expect(payload.projection).toHaveLength(6);
  });

  it('compounds monthly interest when an annual rate is provided', async () => {
    const res = mockRes();
    await simulateForecast(mockReq({ body: { monthlySaving: 100, months: 2, initialSavings: 0, annualRatePercent: 12 } }), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    // month 1: (0+100) * (1 + 0.01) = 101
    expect(payload.projection[0].balance).toBeCloseTo(101, 2);
  });

  it('does not apply compounding when the rate is 0', async () => {
    const res = mockRes();
    await simulateForecast(mockReq({ body: { monthlySaving: 50, months: 3, initialSavings: 10, annualRatePercent: 0 } }), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.finalBalance).toBe(10 + 50 * 3);
  });

  it('floors a fractional months value to at least 1', async () => {
    const res = mockRes();
    await simulateForecast(mockReq({ body: { months: 0.4 } }), res, mockNext());
    expect(res.json.mock.calls[0][0].months).toBe(1);
  });
});
