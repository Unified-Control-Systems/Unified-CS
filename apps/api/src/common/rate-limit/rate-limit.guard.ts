import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';

import { RedisService } from '../redis/redis.service.js';
import { clientIpKey } from './client-ip.js';
import type { RateLimitRule } from './rate-limit.decorator.js';

export const RATE_LIMIT_RULES_KEY = 'rate_limit_rules';

// A fixed window that starts with the first request. Atomic, so that a counter
// can never be left without an expiry.
const CONSUME_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('PTTL', KEYS[1]) }`;

const REFUND_SCRIPT = `
if tonumber(redis.call('GET', KEYS[1]) or '0') > 0 then
  redis.call('DECR', KEYS[1])
end`;

const REDIS_TIMEOUT_MS = 500;
const WARNING_INTERVAL_MS = 60_000;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);
  private lastWarningAt = 0;

  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules =
      this.reflector.get<RateLimitRule[] | undefined>(
        RATE_LIMIT_RULES_KEY,
        context.getHandler(),
      ) ?? [];
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const refundable: string[] = [];

    for (const rule of rules) {
      const value = rule.key ? rule.key(request) : clientIpKey(request);
      if (value === undefined) continue;

      const digest = createHash('sha256').update(value).digest('hex');
      const key = `rate-limit:${rule.name}:${digest}`;
      const usage = await this.run<[number, number]>(
        CONSUME_SCRIPT,
        key,
        rule.windowSeconds * 1000,
      );
      // Redis is down: availability of the route wins over limiting it.
      if (!usage) continue;

      const [count, ttlMs] = usage;
      if (count > rule.limit) {
        const retryAfter = Math.max(Math.ceil(ttlMs / 1000), 1);
        response.setHeader('Retry-After', String(retryAfter));
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: `Too many attempts. Try again in ${retryAfter} seconds.`,
            error: 'Too Many Requests',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (rule.onlyFailures) refundable.push(key);
    }

    if (refundable.length > 0) {
      response.once('finish', () => {
        if (response.statusCode >= 400) return;
        for (const key of refundable) void this.run(REFUND_SCRIPT, key);
      });
    }

    return true;
  }

  /** Runs a script on one key; resolves to undefined when Redis fails. */
  private async run<T>(
    script: string,
    key: string,
    ...args: number[]
  ): Promise<T | undefined> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Redis timed out')),
          REDIS_TIMEOUT_MS,
        );
      });
      return (await Promise.race([
        this.redis.getClient().eval(script, 1, key, ...args),
        timeout,
      ])) as T;
    } catch (error) {
      if (Date.now() - this.lastWarningAt > WARNING_INTERVAL_MS) {
        this.lastWarningAt = Date.now();
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        this.logger.warn(`Rate limiting is not enforced: ${message}`);
      }
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
