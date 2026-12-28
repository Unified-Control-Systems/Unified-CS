import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { RATE_LIMIT_RULES_KEY, RateLimitGuard } from './rate-limit.guard.js';

export interface RateLimitRule {
  /** Unique name of the counter. Endpoints using the same name share it. */
  name: string;
  /** Requests allowed per window and key. */
  limit: number;
  windowSeconds: number;
  /**
   * What to count by; defaults to the client IP. Guards run before DTO
   * validation, so treat `request.body` as untrusted. Return undefined to skip
   * the rule for this request. Keys are hashed before they reach Redis.
   */
  key?: (request: Request) => string | undefined;
  /** Give the attempt back when the request succeeds: only failures count. */
  onlyFailures?: boolean;
}

/**
 * Limits how often a route may be called; excess calls get 429 + Retry-After.
 * RedisModule is global, so no module changes are needed:
 *
 *   @Post('forgot-password')
 *   @RateLimit(
 *     { name: 'forgot-account', limit: 3, windowSeconds: 900, key: accountKey },
 *     { name: 'forgot-ip', limit: 20, windowSeconds: 900 },
 *   )
 *
 * Rules are checked in order and the first exceeded one stops the check, so a
 * request rejected by one rule does not use up the rules after it: put the
 * narrowest rule first. Leave `onlyFailures` off where success is what costs
 * (sending email, creating accounts).
 *
 * All web traffic reaches the API through the Next.js server. Unless TRUST_PROXY
 * covers that server, IP rules see one address for every web user, so keep IP
 * limits generous.
 *
 * If Redis is unavailable requests are allowed (and a warning is logged).
 */
export const RateLimit = (...rules: RateLimitRule[]) =>
  applyDecorators(
    SetMetadata(RATE_LIMIT_RULES_KEY, rules),
    UseGuards(RateLimitGuard),
  );
