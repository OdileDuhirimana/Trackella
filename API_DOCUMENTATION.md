# API Documentation

Interactive docs are available at:

`/api-docs`

## New High-Impact Endpoints
- `GET /api/insights/health`
  Returns a weighted financial health score (0-100) with component breakdown and recommendations.
- `GET /api/insights/anomalies`
  Detects unusual transactions using statistical baselines.
- `GET /api/goals`
  Lists savings goals.
- `POST /api/goals`
  Creates a savings goal.
- `POST /api/goals/:id/contribute`
  Adds savings contributions and auto-completes goals when target is reached.
- `GET /api/goals/summary`
  Returns aggregate progress across all goals.
- `POST /api/recurring`
  Creates recurring expense automation rules.
- `POST /api/recurring/process-due`
  Materializes due recurring rules into actual expenses.
- `GET /api/exports/me?format=json|csv`
  Exports complete user data snapshot in JSON or CSV.
