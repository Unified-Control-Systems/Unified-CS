export interface SharedRedisConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: Record<string, never>;
  maxRetriesPerRequest: null;
}

/**
 * Builds shared Redis connection options from environment variables.
 * Supports either REDIS_URL or discrete REDIS_HOST / REDIS_PORT / REDIS_PASSWORD vars.
 */
export function getRedisConnectionOptions(): SharedRedisConnectionOptions {
  const redisUrl = process.env.REDIS_URL?.trim();

  if (redisUrl) {
    const parsed = new URL(redisUrl);
    const parsedDb = parsed.pathname.replace(/^\//, '');
    const db = parsedDb ? Number(parsedDb) : undefined;

    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 6379,
      ...(parsed.username
        ? { username: decodeURIComponent(parsed.username) }
        : {}),
      ...(parsed.password
        ? { password: decodeURIComponent(parsed.password) }
        : {}),
      ...(Number.isInteger(db) ? { db } : {}),
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      // Required by BullMQ workers so blocking commands do not time out.
      maxRetriesPerRequest: null,
    };
  }

  const port = Number(process.env.REDIS_PORT ?? 6379);
  const password = process.env.REDIS_PASSWORD?.trim();
  const dbEnv = process.env.REDIS_DB?.trim();
  const db = dbEnv ? Number(dbEnv) : undefined;

  return {
    host: process.env.REDIS_HOST?.trim() || '127.0.0.1',
    port: Number.isFinite(port) ? port : 6379,
    ...(password ? { password } : {}),
    ...(Number.isInteger(db) ? { db } : {}),
    maxRetriesPerRequest: null,
  };
}
