import type { Request } from 'express';

import { clientIpKey } from '../../common/rate-limit/client-ip.js';
import type { RateLimitRule } from '../../common/rate-limit/rate-limit.decorator.js';

const MINUTE = 60;

function bodyField(request: Request, field: string): string | undefined {
  const value = (request.body as Record<string, unknown> | undefined)?.[field];
  return typeof value === 'string' ? value.trim().toLowerCase() : undefined;
}

function accountKey(request: Request): string | undefined {
  const slug = bodyField(request, 'organizationSlug');
  const email = bodyField(request, 'email');
  return slug && email ? `${slug}|${email}` : undefined;
}

/**
 * Only failed attempts count, so normal use never gets near these limits.
 *
 * - One client gets 10 wrong passwords per account. Further attempts stop at
 *   this rule and do not use up the two below.
 * - The account-wide limit catches guessing spread over many addresses. It is
 *   higher, so a single client cannot lock the owner out from elsewhere.
 * - The IP limit catches trying many accounts. Web users share the address of
 *   the Next.js server unless TRUST_PROXY is set, so it is generous and short.
 */
export const LOGIN_RATE_LIMITS: RateLimitRule[] = [
  {
    name: 'login-account-ip',
    limit: 10,
    windowSeconds: 15 * MINUTE,
    key: (request) => {
      const account = accountKey(request);
      return account && `${account}|${clientIpKey(request)}`;
    },
    onlyFailures: true,
  },
  {
    name: 'login-ip',
    limit: 100,
    windowSeconds: MINUTE,
    onlyFailures: true,
  },
  {
    name: 'login-account',
    limit: 50,
    windowSeconds: 15 * MINUTE,
    key: accountKey,
    onlyFailures: true,
  },
];

/** Refresh tokens cannot be guessed; this only stops clients that keep failing. */
export const REFRESH_RATE_LIMITS: RateLimitRule[] = [
  {
    name: 'refresh-token',
    limit: 10,
    windowSeconds: MINUTE,
    key: (request) => bodyField(request, 'refreshToken'),
    onlyFailures: true,
  },
  {
    name: 'refresh-ip',
    limit: 300,
    windowSeconds: MINUTE,
    onlyFailures: true,
  },
];

/**
 * Every request counts for the endpoints below that send email: each success
 * costs a message. The account limit is higher than the one per client, so one
 * client cannot use up the owner's own requests.
 */
function emailRequestLimits(name: string): RateLimitRule[] {
  return [
    {
      name: `${name}-account-ip`,
      limit: 5,
      windowSeconds: 15 * MINUTE,
      key: (request) => {
        const account = accountKey(request);
        return account && `${account}|${clientIpKey(request)}`;
      },
    },
    { name: `${name}-ip`, limit: 60, windowSeconds: 15 * MINUTE },
    {
      name: `${name}-account`,
      limit: 20,
      windowSeconds: 60 * MINUTE,
      key: accountKey,
    },
  ];
}

export const FORGOT_PASSWORD_RATE_LIMITS = emailRequestLimits('forgot');
export const RESEND_VERIFICATION_RATE_LIMITS = emailRequestLimits('resend');

/** The address rule stops someone flooding a stranger's inbox with new slugs. */
export const REGISTER_RATE_LIMITS: RateLimitRule[] = [
  {
    name: 'register-email',
    limit: 10,
    windowSeconds: 60 * MINUTE,
    key: (request) => bodyField(request, 'email'),
  },
  { name: 'register-ip', limit: 60, windowSeconds: 60 * MINUTE },
];

/** One-time tokens cannot be guessed; this only stops clients that keep failing. */
export const ONE_TIME_TOKEN_RATE_LIMITS: RateLimitRule[] = [
  {
    name: 'one-time-token-ip',
    limit: 100,
    windowSeconds: MINUTE,
    onlyFailures: true,
  },
];

/** Stops a stolen session being used to guess the password. */
export const CHANGE_PASSWORD_RATE_LIMITS: RateLimitRule[] = [
  {
    name: 'change-password-user',
    limit: 10,
    windowSeconds: 15 * MINUTE,
    // Set by JwtAuthGuard, which must run first.
    key: (request) => request.user?.sub,
    onlyFailures: true,
  },
];
