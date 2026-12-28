import type { Request } from 'express';
import { isIPv6 } from 'node:net';

/**
 * Value for Express' `trust proxy` setting, from TRUST_PROXY: the number of
 * proxies in front of the API, or a comma-separated list of their addresses,
 * CIDR ranges or Express names (loopback, linklocal, uniquelocal).
 *
 * Unset means X-Forwarded-For is ignored. Trusting every sender ("true") is
 * refused, because clients could then choose their own IP address.
 */
export function getTrustProxySetting(
  env: NodeJS.ProcessEnv = process.env,
): number | string | false {
  const value = env.TRUST_PROXY?.trim();
  if (!value || value === 'false') return false;
  if (value === 'true') {
    throw new Error(
      'TRUST_PROXY=true is not supported; list the trusted proxies instead',
    );
  }
  return /^\d+$/.test(value) ? Number(value) : value;
}

/**
 * Identifies the client for rate limiting. An IPv6 client usually controls a
 * whole /64 network, so those are counted as one.
 */
export function clientIpKey(request: Request): string {
  const ip = (request.ip ?? 'unknown').replace(/^::ffff:(?=\d+\.)/i, '');
  if (!isIPv6(ip)) return ip;

  const [head, tail] = ip.split('%')[0].split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const tailGroups = tail ? tail.split(':') : [];
    while (groups.length + tailGroups.length < 8) groups.push('0');
    groups.push(...tailGroups);
  }
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}
