export interface ValidatedEnvSummary {
  nodeEnv: string;
  port: number;
  storageDriver: 'local' | 's3';
  redisConfiguredViaUrl: boolean;
  warnings: string[];
}

/**
 * Validates required runtime configuration at API module initialization.
 * Throws descriptive errors for missing or malformed critical variables.
 */
export function validateEnv(
  env: NodeJS.ProcessEnv = process.env,
): ValidatedEnvSummary {
  if (env.SKIP_ENV_VALIDATION === 'true') {
    return {
      nodeEnv: env.NODE_ENV ?? 'development',
      port: Number(env.PORT ?? 4000),
      storageDriver: env.STORAGE_DRIVER === 's3' ? 's3' : 'local',
      redisConfiguredViaUrl: Boolean(env.REDIS_URL?.trim()),
      warnings: ['Environment validation skipped via SKIP_ENV_VALIDATION=true'],
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const nodeEnv = env.NODE_ENV?.trim() || 'development';

  if (!env.DATABASE_URL?.trim()) {
    errors.push('DATABASE_URL is required');
  }

  const jwtSecret = env.JWT_ACCESS_SECRET?.trim() ?? '';
  if (!jwtSecret) {
    errors.push('JWT_ACCESS_SECRET is required');
  } else if (jwtSecret.length < 32) {
    if (nodeEnv === 'production') {
      errors.push(
        'JWT_ACCESS_SECRET must be at least 32 characters in production',
      );
    } else {
      warnings.push(
        'JWT_ACCESS_SECRET is shorter than 32 characters (acceptable only outside production)',
      );
    }
  }

  const redisUrl = env.REDIS_URL?.trim();
  const redisHost = env.REDIS_HOST?.trim();
  if (!redisUrl && !redisHost) {
    if (nodeEnv === 'production') {
      errors.push('Either REDIS_URL or REDIS_HOST must be set in production');
    } else {
      warnings.push(
        'Neither REDIS_URL nor REDIS_HOST is set; Redis client will default to 127.0.0.1',
      );
    }
  }

  const rawPort = env.PORT?.trim();
  let port = 4000;
  if (rawPort) {
    const parsedPort = Number(rawPort);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      errors.push('PORT must be an integer between 1 and 65535');
    } else {
      port = parsedPort;
    }
  }

  const storageDriver = env.STORAGE_DRIVER?.trim() === 's3' ? 's3' : 'local';
  if (env.STORAGE_DRIVER?.trim() && !['local', 's3'].includes(env.STORAGE_DRIVER.trim())) {
    errors.push('STORAGE_DRIVER must be either "local" or "s3"');
  }

  if (storageDriver === 's3') {
    for (const key of [
      'S3_BUCKET',
      'S3_REGION',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
    ] as const) {
      if (!env[key]?.trim()) {
        errors.push(`${key} is required when STORAGE_DRIVER=s3`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid API environment configuration:\n- ${errors.join('\n- ')}`);
  }

  return {
    nodeEnv,
    port,
    storageDriver,
    redisConfiguredViaUrl: Boolean(redisUrl),
    warnings,
  };
}
