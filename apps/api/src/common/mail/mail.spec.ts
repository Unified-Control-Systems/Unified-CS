import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateEnv } from '../config/env.validation.js';
import { getMailConfig } from './mail.config.js';
import { MailService } from './mail.service.js';

const SMTP = {
  SMTP_HOST: 'smtp.example.test',
  MAIL_FROM: 'ERP <erp@example.test>',
  WEB_APP_URL: 'https://erp.example.test/',
};

describe('getMailConfig', () => {
  it('logs in development and captures in test when SMTP is missing', () => {
    expect(getMailConfig({}).mode).toBe('log');
    expect(getMailConfig({ NODE_ENV: 'development' }).mode).toBe('log');
    expect(getMailConfig({ NODE_ENV: 'test' }).mode).toBe('capture');
  });

  it.each(['production', 'staging'])(
    'never falls back to logging in %s',
    (NODE_ENV) => {
      const config = getMailConfig({ NODE_ENV });

      expect(config.mode).toBe('unavailable');
      expect(config.problems).toEqual([
        'SMTP_HOST is not set',
        'WEB_APP_URL is not set',
      ]);
    },
  );

  it('uses SMTP, with TLS required in production', () => {
    expect(getMailConfig({ NODE_ENV: 'production', ...SMTP })).toMatchObject({
      mode: 'smtp',
      webAppUrl: 'https://erp.example.test',
      smtp: { port: 587, secure: false, requireTls: true },
    });
    expect(
      getMailConfig({ NODE_ENV: 'production', ...SMTP, SMTP_PORT: '465' }).smtp,
    ).toMatchObject({ port: 465, secure: true });
  });
});

describe('MailService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('reports a missing production configuration and leaks no message', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SMTP_HOST', '');
    const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
      (level) =>
        vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );

    const service = new MailService();
    service.onModuleInit();

    expect(service.isAvailable).toBe(false);
    await expect(
      service.send({
        to: 'a@example.test',
        subject: 's',
        text: 'secret-token',
        html: 'secret-token',
      }),
    ).rejects.toThrow('Email delivery is not configured');

    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(logged).toContain('Email delivery is NOT configured');
    expect(logged).not.toContain('secret-token');
    expect(service.captured).toHaveLength(0);
  });

  it('puts the token in the fragment of the configured web URL', () => {
    vi.stubEnv('WEB_APP_URL', 'https://erp.example.test/');

    expect(new MailService().buildWebLink('/reset-password', 'abc')).toBe(
      'https://erp.example.test/reset-password#token=abc',
    );
  });
});

describe('validateEnv: mail settings', () => {
  const base = {
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
    JWT_ACCESS_SECRET: 'a-very-secure-production-secret-32-plus-chars',
    REDIS_HOST: 'localhost',
  };

  it('accepts a complete configuration', () => {
    expect(() => validateEnv({ ...base, ...SMTP })).not.toThrow();
  });

  it.each([
    [{ SMTP_HOST: 'smtp.example.test' }, /MAIL_FROM is required/],
    [{ SMTP_PORT: '70000' }, /SMTP_PORT must be/],
    [{ SMTP_SECURE: 'yes' }, /SMTP_SECURE must be/],
    [{ SMTP_USER: 'someone' }, /must be set together/],
    [{ WEB_APP_URL: 'javascript:alert(1)' }, /WEB_APP_URL must be/],
    [{ WEB_APP_URL: 'erp.example.test' }, /WEB_APP_URL must be/],
  ])('rejects %o', (extra, message) => {
    expect(() => validateEnv({ ...base, ...extra })).toThrow(message);
  });
});
