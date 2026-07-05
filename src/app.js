import { randomUUID } from 'crypto';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import helmet from 'helmet';
import { testConnection, initializeDatabase, pool } from './config/database.js';
import { specs, swaggerUi } from './config/swagger.js';
import { getEnvConfig } from './config/env.js';
import { initSentry, Sentry } from './config/sentry.js';
import {
  securityHeaders,
  securityLogger,
  sanitizeInput,
  requestSizeLimit,
  apiRateLimit,
  authRateLimit
} from './middleware/security.js';
import { SystemService } from './services/databaseService.js';
import authRoutes from './routes/auth.js';
import expensesRoutes from './routes/expenses.js';
import insightsRoutes from './routes/insights.js';
import budgetsRoutes from './routes/budgets.js';
import gamifyRoutes from './routes/gamify.js';
import moodsRoutes from './routes/moods.js';
import forecastRoutes from './routes/forecast.js';
import chatRoutes from './routes/chat.js';
import chatSessionsRoutes from './routes/chatSessions.js';
import notificationsRoutes from './routes/notifications.js';
import goalsRoutes from './routes/goals.js';
import recurringRoutes from './routes/recurring.js';
import exportsRoutes from './routes/exports.js';
import adminRoutes from './routes/admin.js';

let env;
try {
  env = getEnvConfig();
} catch (error) {
  console.error(`❌ Invalid environment configuration: ${error.message}`);
  process.exit(1);
}

// Opt-in: no-ops entirely if SENTRY_DSN is unset (see src/config/sentry.js).
initSentry();

const app = express();
app.set('trust proxy', env.trustProxy ? 1 : false);

app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false
}));

const allowAllOrigins = env.corsOrigins.includes('*');
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowAllOrigins || env.corsOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin not allowed by CORS policy'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));

app.use(securityHeaders);
app.use(requestSizeLimit(env.requestSizeLimit));
app.use(sanitizeInput);
app.use(securityLogger);
app.use(express.json({ limit: env.requestSizeLimit }));
app.use(express.urlencoded({ extended: true, limit: env.requestSizeLimit }));
app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));
app.use(apiRateLimit);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs, {
  explorer: true,
  customCss: '.swagger-ui .topbar { display: none }',
  customSiteTitle: 'Trackella API Documentation'
}));

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    name: 'Trackella',
    environment: env.nodeEnv,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/ready', async (req, res) => {
  try {
    const dbReady = await SystemService.ping();
    if (!dbReady) {
      return res.status(503).json({ status: 'not-ready', dependency: 'database' });
    }
    return res.json({ status: 'ready', dependency: 'database' });
  } catch (error) {
    return res.status(503).json({ status: 'not-ready', dependency: 'database', error: error.message });
  }
});

app.use('/api/auth', authRateLimit, authRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/insights', insightsRoutes);
app.use('/api/budgets', budgetsRoutes);
app.use('/api/gamify', gamifyRoutes);
app.use('/api/moods', moodsRoutes);
app.use('/api/forecast', forecastRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/chat', chatSessionsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/goals', goalsRoutes);
app.use('/api/recurring', recurringRoutes);
app.use('/api/exports', exportsRoutes);
app.use('/api/admin', adminRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use((err, req, res, next) => {
  const isBadJson = err instanceof SyntaxError && err.status === 400 && 'body' in err;
  const status = isBadJson ? 400 : (err.status || 500);
  const message = isBadJson ? 'Invalid JSON payload' : (err.message || 'Internal Server Error');

  // Only unexpected server-side failures (5xx) go to Sentry — routine 4xx
  // (validation failures, 401s, 404s) are expected client-driven outcomes,
  // not incidents, and reporting all of them would drown real errors in
  // noise (and burn a free-tier event quota fast). Sentry.captureException
  // is a safe no-op when SENTRY_DSN is unset (see src/config/sentry.js), so
  // this line has zero effect in an environment without error tracking
  // configured.
  if (status >= 500) {
    Sentry.captureException(err, {
      extra: { requestId: req.requestId, method: req.method, path: req.originalUrl }
    });
  }

  console.error('Error:', {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    status,
    message
  });

  res.status(status).json({
    error: message,
    requestId: req.requestId
  });
});

let server;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 Received ${signal}. Shutting down gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error('❌ Forced shutdown after timeout.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
    clearTimeout(forceExitTimer);
    console.log('✅ Shutdown complete.');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error during shutdown:', error.message);
    process.exit(1);
  }
}

async function startServer() {
  try {
    const connected = await testConnection();
    if (!connected) {
      console.error('❌ Failed to connect to database. Please check your MySQL configuration.');
      process.exit(1);
    }

    const initialized = await initializeDatabase();
    if (!initialized) {
      console.error('❌ Failed to initialize database tables.');
      process.exit(1);
    }

    server = app.listen(env.port, () => {
      console.log(`🚀 Trackella API running on http://localhost:${env.port}`);
      console.log(`📊 MySQL database connected and initialized`);
    });
  } catch (error) {
    console.error('❌ Server startup failed:', error.message);
    process.exit(1);
  }
}

// WHY this guard exists: this module used to call startServer() (and
// register SIGTERM/SIGINT handlers) unconditionally at import time. That
// made it impossible to `import app from './app.js'` anywhere else — e.g. a
// supertest-based integration test — without also binding a real port and
// opening a real MySQL connection pool as an uncontrollable side effect of
// merely importing the module. Real process startup (`node src/app.js` /
// `npm start`) still boots exactly as before; anything that imports this
// module for its `app` export alone (tests, tooling) gets a plain,
// side-effect-free Express app and decides for itself whether/how to start
// a listener and a database connection.
const isMainModule = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) {
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  startServer();
}

export { startServer };
export default app;
