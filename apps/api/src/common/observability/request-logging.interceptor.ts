import { randomUUID } from 'node:crypto';
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  NestInterceptor,
  Optional,
} from '@nestjs/common';

export const STRUCTURED_LOGGER = Symbol('STRUCTURED_LOGGER');
import { pino, type Logger } from 'pino';
import { catchError, Observable, tap, throwError } from 'rxjs';

interface HttpRequestShape {
  method: string;
  url: string;
  originalUrl?: string;
  headers: Record<string, string | string[] | undefined>;
  requestId?: string;
  user?: {
    sub?: string;
    organizationId?: string;
  };
}

interface HttpResponseShape {
  statusCode: number;
  setHeader(name: string, value: string): void;
}

export function createStructuredLogger(): Logger {
  return pino({
    level:
      process.env.LOG_LEVEL?.trim() ||
      (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
    base: {
      service: 'erp-api',
      env: process.env.NODE_ENV?.trim() || 'development',
    },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'password',
        'token',
      ],
      remove: true,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  private readonly logger: Logger;

  constructor(
    @Optional() @Inject(STRUCTURED_LOGGER) logger?: Logger,
  ) {
    this.logger = logger ?? createStructuredLogger();
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<HttpRequestShape>();
    const res = http.getResponse<HttpResponseShape>();

    const headerRequestId = req.headers['x-request-id'];
    const rawRequestId = Array.isArray(headerRequestId)
      ? headerRequestId[0]
      : headerRequestId;
    const requestId = rawRequestId?.trim() || randomUUID();

    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const startedAt = Date.now();
    const path = req.originalUrl ?? req.url;

    return next.handle().pipe(
      tap(() => {
        const statusCode = res.statusCode ?? 200;
        const durationMs = Date.now() - startedAt;
        this.logCompletion(req, path, statusCode, durationMs);
      }),
      catchError((error: unknown) => {
        const statusCode =
          error instanceof HttpException ? error.getStatus() : 500;
        const durationMs = Date.now() - startedAt;
        const errorMessage =
          error instanceof Error ? error.message : 'Unhandled exception';
        const errorName = error instanceof Error ? error.name : 'UnknownError';

        this.logCompletion(req, path, statusCode, durationMs, {
          errorName,
          errorMessage,
        });

        if (statusCode >= 500) {
          void this.sendWebhookAlert({
            event: 'API_SERVER_ERROR',
            requestId,
            method: req.method,
            path,
            statusCode,
            durationMs,
            organizationId: req.user?.organizationId ?? null,
            userId: req.user?.sub ?? null,
            errorName,
            errorMessage,
            timestamp: new Date().toISOString(),
          });
        }

        return throwError(() => error);
      }),
    );
  }

  private logCompletion(
    req: HttpRequestShape,
    path: string,
    statusCode: number,
    durationMs: number,
    errorContext?: { errorName: string; errorMessage: string },
  ): void {
    const payload = {
      requestId: req.requestId,
      method: req.method,
      path,
      statusCode,
      durationMs,
      organizationId: req.user?.organizationId ?? null,
      userId: req.user?.sub ?? null,
      ...errorContext,
    };

    if (statusCode >= 500) {
      this.logger.error(payload, 'HTTP request failed');
      return;
    }

    if (statusCode >= 400) {
      this.logger.warn(payload, 'HTTP request rejected');
      return;
    }

    this.logger.info(payload, 'HTTP request completed');
  }

  private async sendWebhookAlert(
    payload: Record<string, unknown>,
  ): Promise<void> {
    const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
    if (!webhookUrl) {
      return;
    }

    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(3000),
      });
    } catch (error) {
      this.logger.warn(
        {
          err: error instanceof Error ? error.message : 'Unknown error',
        },
        'Failed to deliver error alert webhook',
      );
    }
  }
}
