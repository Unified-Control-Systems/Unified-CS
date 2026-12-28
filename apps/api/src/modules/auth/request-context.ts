import type { Request } from 'express';

export interface RequestContext {
  ipAddress?: string;
  userAgent?: string;
}

const MAX_USER_AGENT_LENGTH = 512;

/**
 * Where a request came from, for session lists and audit rows. `request.ip`
 * follows X-Forwarded-For only when TRUST_PROXY allows it (see main.ts).
 */
export function getRequestContext(request: Request): RequestContext {
  return {
    ipAddress: request.ip,
    userAgent: request.headers['user-agent']?.slice(0, MAX_USER_AGENT_LENGTH),
  };
}
