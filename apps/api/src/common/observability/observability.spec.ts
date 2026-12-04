import { CallHandler, ExecutionContext, InternalServerErrorException } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateEnv } from '../config/env.validation.js';
import { RequestLoggingInterceptor } from './request-logging.interceptor.js';

describe('validateEnv', () => {
  it('accepts valid local environment variables', () => {
    const summary = validateEnv({
      NODE_ENV: 'production',
      PORT: '4000',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/unified_cs',
      JWT_ACCESS_SECRET: 'a-very-secure-production-secret-32-plus-chars',
      REDIS_HOST: '127.0.0.1',
      STORAGE_DRIVER: 'local',
    });

    expect(summary).toEqual({
      nodeEnv: 'production',
      port: 4000,
      storageDriver: 'local',
      redisConfiguredViaUrl: false,
      warnings: [],
    });
  });

  it('rejects missing critical variables and short JWT secret in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'too-short',
        STORAGE_DRIVER: 's3',
      }),
    ).toThrow(/DATABASE_URL is required/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        JWT_ACCESS_SECRET: 'short',
        REDIS_HOST: 'localhost',
        STORAGE_DRIVER: 's3',
      }),
    ).toThrow(/S3_BUCKET is required when STORAGE_DRIVER=s3/);
  });
});

describe('RequestLoggingInterceptor', () => {
  const originalWebhook = process.env.ALERT_WEBHOOK_URL;

  afterEach(() => {
    process.env.ALERT_WEBHOOK_URL = originalWebhook;
    vi.restoreAllMocks();
  });

  function createHttpContext(headers: Record<string, string> = {}) {
    const responseHeaders: Record<string, string> = {};
    const req = {
      method: 'GET',
      url: '/api/v1/inventory/products',
      headers,
      user: {
        sub: 'user-1',
        organizationId: 'org-1',
      },
    };
    const res = {
      statusCode: 200,
      setHeader: vi.fn((key: string, val: string) => {
        responseHeaders[key.toLowerCase()] = val;
      }),
    };

    const ctx = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    } as unknown as ExecutionContext;

    return { ctx, req, res, responseHeaders };
  }

  it('propagates x-request-id and logs structured request metadata', async () => {
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const interceptor = new RequestLoggingInterceptor(logger as never);
    const { ctx, responseHeaders } = createHttpContext({
      'x-request-id': 'req-trace-123',
    });

    const next: CallHandler = {
      handle: () => of({ ok: true }),
    };

    const result = await lastValueFrom(interceptor.intercept(ctx, next));
    expect(result).toEqual({ ok: true });
    expect(responseHeaders['x-request-id']).toBe('req-trace-123');
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req-trace-123',
        method: 'GET',
        path: '/api/v1/inventory/products',
        statusCode: 200,
        organizationId: 'org-1',
        userId: 'user-1',
      }),
      'HTTP request completed',
    );
  });

  it('logs 5xx errors and dispatches alert webhook when configured', async () => {
    process.env.ALERT_WEBHOOK_URL = 'https://alerts.example.test/webhook';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));

    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const interceptor = new RequestLoggingInterceptor(logger as never);
    const { ctx } = createHttpContext();

    const next: CallHandler = {
      handle: () =>
        throwError(() => new InternalServerErrorException('Database timeout')),
    };

    await expect(
      lastValueFrom(interceptor.intercept(ctx, next)),
    ).rejects.toThrow('Database timeout');

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        errorMessage: 'Database timeout',
      }),
      'HTTP request failed',
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://alerts.example.test/webhook',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
