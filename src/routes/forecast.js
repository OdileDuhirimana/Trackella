import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { simulateForecast, validateForecast } from '../controllers/forecastController.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Forecast Engine
 *   description: Financial projections and simulations
 */

/**
 * @swagger
 * /api/forecast:
 *   post:
 *     summary: Generate financial forecast
 *     description: Create financial projections and savings simulations
 *     tags: [Forecast Engine]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - monthlySaving
 *               - months
 *             properties:
 *               monthlySaving:
 *                 type: number
 *                 format: float
 *                 minimum: 0
 *                 description: Monthly savings amount
 *                 example: 500.00
 *               months:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 60
 *                 description: Number of months to project
 *                 example: 12
 *               initialSavings:
 *                 type: number
 *                 format: float
 *                 minimum: 0
 *                 default: 0
 *                 description: Initial savings amount
 *                 example: 1000.00
 *               annualRatePercent:
 *                 type: number
 *                 format: float
 *                 minimum: 0
 *                 maximum: 20
 *                 default: 3
 *                 description: Annual interest rate percentage
 *                 example: 3.5
 *     responses:
 *       200:
 *         description: Forecast generated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 projections:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       month:
 *                         type: integer
 *                         description: Month number
 *                         example: 1
 *                       totalSavings:
 *                         type: number
 *                         format: float
 *                         description: Total savings at end of month
 *                         example: 1500.00
 *                       monthlyContribution:
 *                         type: number
 *                         format: float
 *                         description: Monthly contribution
 *                         example: 500.00
 *                       interestEarned:
 *                         type: number
 *                         format: float
 *                         description: Interest earned this month
 *                         example: 4.17
 *                 summary:
 *                   type: object
 *                   properties:
 *                     totalContributed:
 *                       type: number
 *                       format: float
 *                       description: Total amount contributed
 *                       example: 6000.00
 *                     totalInterest:
 *                       type: number
 *                       format: float
 *                       description: Total interest earned
 *                       example: 150.25
 *                     finalAmount:
 *                       type: number
 *                       format: float
 *                       description: Final savings amount
 *                       example: 6150.25
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post('/', authRequired, validateForecast, simulateForecast);

export default router;
