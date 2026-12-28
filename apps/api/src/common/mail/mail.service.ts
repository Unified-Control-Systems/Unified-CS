import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { getMailConfig, type MailConfig } from './mail.config.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const MAX_CAPTURED_MESSAGES = 100;

/**
 * Delivers one message, or throws so that the calling queue job is retried.
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private readonly config: MailConfig = getMailConfig();
  private readonly transporter?: Transporter;

  /** Messages kept in `capture` mode, for tests. */
  readonly captured: MailMessage[] = [];

  constructor() {
    const { smtp } = this.config;
    if (smtp) {
      this.transporter = createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        requireTLS: smtp.requireTls,
        auth: smtp.user
          ? { user: smtp.user, pass: smtp.password ?? '' }
          : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
  }

  onModuleInit(): void {
    if (this.config.mode === 'unavailable') {
      this.logger.error(
        `Email delivery is NOT configured: ${this.config.problems.join('; ')}. ` +
          'Registration, email verification and password reset will answer 503 until it is.',
      );
    } else if (this.config.mode === 'log') {
      this.logger.warn(
        'SMTP_HOST is not set: emails, including their links, are written to this log instead of being sent (development only)',
      );
    }
  }

  get isAvailable(): boolean {
    return this.config.mode !== 'unavailable';
  }

  /**
   * Builds a link into the web app from configuration, never from a request.
   * The token goes in the fragment, which browsers do not send to servers, so
   * it stays out of access logs and Referer headers.
   */
  buildWebLink(path: string, token: string): string {
    return `${this.config.webAppUrl}${path}#token=${encodeURIComponent(token)}`;
  }

  async send(message: MailMessage): Promise<void> {
    switch (this.config.mode) {
      case 'smtp':
        await this.transporter!.sendMail({
          from: this.config.from,
          ...message,
        });
        return;
      case 'log':
        this.logger.log(
          `Email to ${message.to}: ${message.subject}\n${message.text}`,
        );
        return;
      case 'capture':
        this.captured.push(message);
        if (this.captured.length > MAX_CAPTURED_MESSAGES) {
          this.captured.shift();
        }
        return;
      case 'unavailable':
        throw new Error('Email delivery is not configured');
    }
  }
}
