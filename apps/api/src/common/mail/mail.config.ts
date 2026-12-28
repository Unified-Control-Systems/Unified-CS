export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  /** Refuse to send in clear text. Always on outside development and test. */
  requireTls: boolean;
  user?: string;
  password?: string;
}

/**
 * - smtp: messages are sent.
 * - log: development without SMTP; the message, links included, is logged.
 * - capture: test without SMTP; messages are kept in memory only.
 * - unavailable: anything else. Nothing is sent and nothing is logged.
 */
export type MailMode = 'smtp' | 'log' | 'capture' | 'unavailable';

export interface MailConfig {
  mode: MailMode;
  from: string;
  webAppUrl: string;
  smtp?: SmtpSettings;
  /** Why the mode is `unavailable`. */
  problems: string[];
}

/**
 * Reads the mail settings. Only an explicit development or test environment
 * (or an unset NODE_ENV, which env validation also treats as development) may
 * fall back to logging: every other value is handled like production.
 */
export function getMailConfig(
  env: NodeJS.ProcessEnv = process.env,
): MailConfig {
  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  const isLocal = nodeEnv === 'development' || nodeEnv === 'test';

  const host = env.SMTP_HOST?.trim();
  const from = env.MAIL_FROM?.trim();
  const webAppUrl = env.WEB_APP_URL?.trim().replace(/\/+$/, '');
  const problems: string[] = [];

  if (!isLocal) {
    if (!host) problems.push('SMTP_HOST is not set');
    if (!webAppUrl) problems.push('WEB_APP_URL is not set');
  }
  if (host && !from) {
    problems.push('MAIL_FROM is not set');
  }

  const base = {
    from: from || 'Unified-CS <no-reply@unified-cs.local>',
    webAppUrl: webAppUrl || 'http://localhost:3000',
    problems,
  };

  if (problems.length > 0) {
    return { ...base, mode: 'unavailable' };
  }

  if (!host) {
    return { ...base, mode: nodeEnv === 'test' ? 'capture' : 'log' };
  }

  const port = Number(env.SMTP_PORT?.trim() || 587);
  const secure = env.SMTP_SECURE?.trim()
    ? env.SMTP_SECURE.trim() === 'true'
    : port === 465;

  return {
    ...base,
    mode: 'smtp',
    smtp: {
      host,
      port,
      secure,
      requireTls: !secure && !isLocal,
      user: env.SMTP_USER?.trim() || undefined,
      password: env.SMTP_PASSWORD || undefined,
    },
  };
}
