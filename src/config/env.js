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

export function getEnvConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const config = {
    nodeEnv,
    port: Number(process.env.PORT) || 3000,
    jwtSecret: process.env.JWT_SECRET || 'dev_secret_change_me',
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS, nodeEnv),
    trustProxy: process.env.TRUST_PROXY === 'true',
    requestSizeLimit: process.env.REQUEST_SIZE_LIMIT || '10mb'
  };

  if (nodeEnv === 'production') {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'dev_secret_change_me') {
      throw new Error('JWT_SECRET must be set to a secure value in production.');
    }
    if (!config.corsOrigins.length) {
      throw new Error('CORS_ORIGINS must be set in production (comma-separated list).');
    }
  }

  return config;
}

export default getEnvConfig;
