import { describe, expect, it } from 'vitest';

import { readCorsOrigins } from './cors-origins.js';

describe('readCorsOrigins', () => {
  it('reads a list', () => {
    expect(
      readCorsOrigins('https://a.example.com, http://localhost:3000,', true),
    ).toEqual(['https://a.example.com', 'http://localhost:3000']);
    expect(readCorsOrigins('', false)).toEqual([]);
  });

  it('allows the local web app only outside production', () => {
    expect(readCorsOrigins(undefined, false)).toEqual([
      'http://localhost:3000',
    ]);
    expect(readCorsOrigins(undefined, true)).toEqual([]);
  });

  it.each([
    '*',
    'null',
    'a.example.com',
    'https://a.example.com/',
    'https://a.example.com/path',
    'https://*.example.com',
    'ftp://a.example.com',
  ])('refuses %s', (value) => {
    expect(() => readCorsOrigins(value, true)).toThrow('CORS_ORIGINS');
  });
});
