import type { Request } from 'express';
import { describe, expect, it } from 'vitest';

import { clientIpKey, getTrustProxySetting } from './client-ip.js';

describe('getTrustProxySetting', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['2', 2],
    ['loopback, 10.0.0.0/8', 'loopback, 10.0.0.0/8'],
  ])('maps %s to %s', (value, expected) => {
    expect(getTrustProxySetting({ TRUST_PROXY: value })).toBe(expected);
  });

  it('refuses to trust every sender', () => {
    expect(() => getTrustProxySetting({ TRUST_PROXY: 'true' })).toThrow();
  });
});

describe('clientIpKey', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:0db8:1:2::9', '2001:db8:1:2::/64'],
    ['2001:db8::9', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
  ])('maps %s to %s', (ip, expected) => {
    expect(clientIpKey({ ip } as Request)).toBe(expected);
  });
});
