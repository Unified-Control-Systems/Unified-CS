import { afterEach, describe, expect, it } from 'vitest';
import { getRedisConnectionOptions } from './redis.config.js';

describe('getRedisConnectionOptions', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('returns default localhost options when env vars are unset', () => {
    delete process.env.REDIS_URL;
    delete process.env.REDIS_HOST;
    delete process.env.REDIS_PORT;
    delete process.env.REDIS_PASSWORD;
    delete process.env.REDIS_DB;

    expect(getRedisConnectionOptions()).toEqual({
      host: '127.0.0.1',
      port: 6379,
      maxRetriesPerRequest: null,
    });
  });

  it('uses discrete REDIS_* environment variables', () => {
    delete process.env.REDIS_URL;
    process.env.REDIS_HOST = 'redis.internal';
    process.env.REDIS_PORT = '6380';
    process.env.REDIS_PASSWORD = 'secret';
    process.env.REDIS_DB = '2';

    expect(getRedisConnectionOptions()).toEqual({
      host: 'redis.internal',
      port: 6380,
      password: 'secret',
      db: 2,
      maxRetriesPerRequest: null,
    });
  });

  it('parses REDIS_URL including TLS and credentials', () => {
    process.env.REDIS_URL = 'rediss://default:p%40ss@cache.example.com:6381/3';

    expect(getRedisConnectionOptions()).toEqual({
      host: 'cache.example.com',
      port: 6381,
      username: 'default',
      password: 'p@ss',
      db: 3,
      tls: {},
      maxRetriesPerRequest: null,
    });
  });
});
