import { afterEach, describe, expect, it, vi } from 'vitest';

describe('API_URL', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('prefers the runtime address over the one fixed at build time', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://localhost:4000/api/v1');
    vi.stubEnv('API_URL', 'http://api:4000/api/v1');
    expect((await import('../lib/server/api-url')).API_URL).toBe(
      'http://api:4000/api/v1',
    );

    vi.resetModules();
    vi.stubEnv('API_URL', '');
    expect((await import('../lib/server/api-url')).API_URL).toBe(
      'http://localhost:4000/api/v1',
    );
  });
});
