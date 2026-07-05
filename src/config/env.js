function parseCorsOrigins(rawOrigins, nodeEnv) {
  if (rawOrigins && rawOrigins.trim()) {
    return rawOrigins
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
  }

  if (nodeEnv === 'production') {
    return [];
  }

  return ['http://localhost:3000', 'http://localhost:3001'];
}

// A prior audit found that src/middleware/auth.js independently re-read
// process.env.JWT_SECRET with its own `|| 'dev_secret_change_me'` fallback,
// completely bypassing the production guard below (which only ever executed
// here, in a module auth.js never imported). Two independent sources of truth
// for the same secret is exactly how that kind of gap happens again, so this
// is now the ONLY place JWT_SECRET is ever read from process.env — every
// other module (auth.js included) must call getEnvConfig().jwtSecret.
//
// The check below is intentionally NOT gated on `nodeEnv === 'production'`.
// A deny-list check ("only refuse in production") fails open for exactly the
// deployment misconfigurations that matter most: NODE_ENV typo'd as 'prod',
// left unset by an orchestrator, or set to 'staging'. Requiring a real,
// non-default secret in every environment closes that class of bug entirely
// rather than trying to enumerate every environment name that should be
// treated as "not safe for the default."
//
// FOLLOW-UP FIX (found during exhaustive functional re-verification of the
// above fix): the original guard only rejected the one literal string
// 'dev_secret_change_me'. That is not actually the value shipped anywhere a
// real deployer would encounter it — .env ships `your_jwt_secret_here`,
// .env.example ships `replace_with_a_secure_random_secret`, and
// docker-compose.yml ships `change_me_for_production`. All three sailed
// straight through the "fixed" guard: `node src/app.js` started up and
// happily signed/verified tokens with the exact placeholder text checked
// into this repo's own .env file. A denylist of one string protects against
// nothing in practice if it isn't the string anyone actually has lying
// around. The guard now rejects an explicit set of every placeholder value
// shipped in this repo's own config files, plus a case-insensitive pattern
// match for the generic wording placeholders tend to use ("change me",
// "replace with...", "your ... here", "placeholder", or the bare word
// "secret") so a *new* placeholder introduced later in some other config
// file is still caught without needing another denylist entry.
const INSECURE_JWT_SECRET_VALUES = new Set([
  'dev_secret_change_me',
  'your_jwt_secret_here',
  'replace_with_a_secure_random_secret',
  'change_me_for_production',
  'changeme',
  'change_me',
  'secret',
  'placeholder'
]);

const INSECURE_JWT_SECRET_PATTERN = /change.?me|replace.?with|your.*here|placeholder|^secret$/i;

function assertSecureJwtSecret(jwtSecret) {
  const isKnownPlaceholder = jwtSecret && (
    INSECURE_JWT_SECRET_VALUES.has(jwtSecret.toLowerCase()) ||
    INSECURE_JWT_SECRET_PATTERN.test(jwtSecret)
  );

  if (!jwtSecret || isKnownPlaceholder) {
    throw new Error(
      'JWT_SECRET must be set to a secure, non-default value. Refusing to start ' +
      '(or sign/verify tokens) with a missing or well-known insecure secret. ' +
      'Set JWT_SECRET in your environment — see .env.example.'
    );
  }
}

let cachedConfig = null;

function computeEnvConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const jwtSecret = process.env.JWT_SECRET;

  assertSecureJwtSecret(jwtSecret);

  const config = {
    nodeEnv,
    port: Number(process.env.PORT) || 3000,
    jwtSecret,
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS, nodeEnv),
    trustProxy: process.env.TRUST_PROXY === 'true',
    requestSizeLimit: process.env.REQUEST_SIZE_LIMIT || '10mb'
  };

  if (nodeEnv === 'production' && !config.corsOrigins.length) {
    throw new Error('CORS_ORIGINS must be set in production (comma-separated list).');
  }

  return config;
}

// Cached so every caller in the process (app.js at boot, auth.js on every
// sign/verify) resolves to the exact same object computed from the exact
// same validation — there is no way for two call sites to disagree about
// what the secret is, or for one to validate it while another skips that
// validation.
export function getEnvConfig() {
  if (!cachedConfig) {
    cachedConfig = computeEnvConfig();
  }
  return cachedConfig;
}

// Test-only escape hatch. Vitest specs that need to assert both the
// "throws when insecure" and "succeeds when secure" branches must be able to
// force re-evaluation between cases; nothing in src/ outside this file (and
// tests) should ever call this.
export function __resetEnvConfigForTests() {
  cachedConfig = null;
}

export default getEnvConfig;
