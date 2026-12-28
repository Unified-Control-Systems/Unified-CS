import type { NextRequest } from "next/server";

/**
 * Passes the browser's address on to the API, which rate-limits by client IP.
 * Next.js fills this header in when no proxy in front of it has done so. The
 * API only believes it when its TRUST_PROXY setting covers this server.
 */
export function forwardedFor(request: NextRequest): Record<string, string> {
  const value = request.headers.get("x-forwarded-for");
  return value ? { "X-Forwarded-For": value } : {};
}
