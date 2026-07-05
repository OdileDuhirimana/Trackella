import rateLimit from 'express-rate-limit';
import { body, validationResult } from 'express-validator';
import xss from 'xss';
import sanitizeHtml from 'sanitize-html';

// Advanced rate limiting configurations
//
// `DISABLE_RATE_LIMIT` is a narrow, explicit opt-in (never the default, never
// implied by NODE_ENV) for the supertest-driven integration suite in
// tests/integration/, which exercises the auth endpoints (5 req/15min limit)
// far more than 5 times per test run against a single in-process app
// instance. It is deliberately NOT tied to NODE_ENV=test, because
// tests/smoke-test.js *also* runs with NODE_ENV=test and specifically
// asserts that rate limiting is enforced (see its "Rate Limiting" case) —
// collapsing both under one flag would silently break that assertion. This
// flag must never be set in production; nothing in this codebase sets it
// except the `test:integration` npm script.
export const createRateLimit = (windowMs, max, message, skipSuccessfulRequests = false) => {
  return rateLimit({
    windowMs,
    max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    skip: () => process.env.DISABLE_RATE_LIMIT === 'true',
    handler: (req, res) => {
      res.status(429).json({
        error: message,
        retryAfter: Math.round(windowMs / 1000)
      });
    }
  });
};

// Specific rate limiters for different endpoints
export const authRateLimit = createRateLimit(
  15 * 60 * 1000, // 15 minutes
  5, // 5 attempts
  'Too many authentication attempts, please try again later.',
  true
);

export const apiRateLimit = createRateLimit(
  15 * 60 * 1000, // 15 minutes
  100, // 100 requests
  'Too many requests, please try again later.'
);

export const strictRateLimit = createRateLimit(
  5 * 60 * 1000, // 5 minutes
  10, // 10 requests
  'Rate limit exceeded, please slow down.'
);

// Input sanitization middleware
export const sanitizeInput = (req, res, next) => {
  const sanitizeObject = (obj) => {
    if (typeof obj !== 'object' || obj === null) return obj;
    
    for (const key in obj) {
      if (typeof obj[key] === 'string') {
        // XSS protection
        obj[key] = xss(obj[key]);
        // HTML sanitization
        obj[key] = sanitizeHtml(obj[key], {
          allowedTags: [],
          allowedAttributes: {}
        });
      } else if (typeof obj[key] === 'object') {
        sanitizeObject(obj[key]);
      }
    }
    return obj;
  };

  if (req.body) {
    req.body = sanitizeObject(req.body);
  }
  if (req.query) {
    req.query = sanitizeObject(req.query);
  }
  if (req.params) {
    req.params = sanitizeObject(req.params);
  }

  next();
};

// Validation error handler
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      error: 'Validation failed',
      details: errors.array().map(err => ({
        field: err.path,
        message: err.msg,
        value: err.value
      }))
    });
  }
  next();
};

// Password strength validation
export const validatePassword = [
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character')
];

// Email validation
export const validateEmail = [
  body('email')
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail()
    .toLowerCase()
];

// Username validation
export const validateUsername = [
  body('username')
    .optional()
    .isLength({ min: 3, max: 30 })
    .withMessage('Username must be between 3 and 30 characters')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Username can only contain letters, numbers, underscores, and hyphens')
];

// Amount validation
export const validateAmount = [
  body('amount')
    .isFloat({ min: 0.01, max: 999999.99 })
    .withMessage('Amount must be between $0.01 and $999,999.99')
    .toFloat()
];

// Category validation
export const validateCategory = [
  body('category')
    .optional()
    .isIn(['Food', 'Transport', 'Entertainment', 'Housing', 'Health', 'Shopping', 'Other'])
    .withMessage('Invalid category')
];

// Mood validation
export const validateMood = [
  body('mood')
    .optional()
    .isIn(['happy', 'sad', 'stressed', 'excited', 'bored', 'anxious', 'calm', 'frustrated'])
    .withMessage('Invalid mood value')
];

// Date validation
export const validateDate = [
  body('date')
    .optional()
    .isISO8601()
    .withMessage('Date must be in ISO 8601 format')
    .toDate()
];

// Budget limit validation
export const validateBudgetLimit = [
  body('limit')
    .isFloat({ min: 1, max: 999999.99 })
    .withMessage('Budget limit must be between $1 and $999,999.99')
    .toFloat()
];

// Month validation
export const validateMonth = [
  body('month')
    .matches(/^\d{4}-\d{2}$/)
    .withMessage('Month must be in YYYY-MM format')
];

// Security headers middleware
export const securityHeaders = (req, res, next) => {
  // Prevent clickjacking
  res.setHeader('X-Frame-Options', 'DENY');
  
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // XSS protection
  res.setHeader('X-XSS-Protection', '1; mode=block');
  
  // Referrer policy
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  // Content Security Policy
  res.setHeader('Content-Security-Policy', 
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-inline'; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data:; " +
    "font-src 'self'; " +
    "connect-src 'self'; " +
    "frame-ancestors 'none';"
  );
  
  next();
};

// Request logging for security monitoring
export const securityLogger = (req, res, next) => {
  const startTime = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    const logData = {
      timestamp: new Date().toISOString(),
      method: req.method,
      url: req.url,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      statusCode: res.statusCode,
      duration: `${duration}ms`,
      userId: req.user?.id || 'anonymous'
    };
    
    // Log suspicious activities
    if (res.statusCode >= 400) {
      console.warn('⚠️  Suspicious activity detected:', logData);
    }
    
    // Log all requests in development
    if (process.env.NODE_ENV === 'development') {
      console.log('📊 Request:', logData);
    }
  });
  
  next();
};

// IP whitelist middleware (for admin endpoints)
export const ipWhitelist = (allowedIPs = []) => {
  return (req, res, next) => {
    const clientIP = req.ip || req.connection.remoteAddress;
    
    if (allowedIPs.length > 0 && !allowedIPs.includes(clientIP)) {
      return res.status(403).json({
        error: 'Access denied from this IP address'
      });
    }
    
    next();
  };
};

// Request size limiter
export const requestSizeLimit = (maxSize = '10mb') => {
  return (req, res, next) => {
    const contentLength = parseInt(req.get('content-length') || '0');
    const maxBytes = parseInt(maxSize.replace('mb', '')) * 1024 * 1024;
    
    if (contentLength > maxBytes) {
      return res.status(413).json({
        error: 'Request entity too large',
        maxSize: maxSize
      });
    }
    
    next();
  };
};
