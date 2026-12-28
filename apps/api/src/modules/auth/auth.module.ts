import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { MailModule } from '../../common/mail/mail.module.js';
import { QUEUE_NAMES } from '../../common/queues/queues.constants.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';
import { AuthAuditService } from './auth-audit.service.js';
import { AuthMailProcessor } from './auth-mail.processor.js';
import { AuthMailQueue } from './auth-mail.queue.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { OneTimeTokenService } from './one-time-token.service.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET,
      signOptions: {
        expiresIn: '15m',
      },
    }),
    BullModule.registerQueue({ name: QUEUE_NAMES.AUTH_MAIL }),
    MailModule,
  ],
  controllers: [AuthController, AccountController],
  providers: [
    AuthService,
    AccountService,
    SessionsService,
    OneTimeTokenService,
    AuthAuditService,
    AuthMailQueue,
    AuthMailProcessor,
    JwtAuthGuard,
  ],
  exports: [
    AuthMailQueue,
    OneTimeTokenService,
    JwtAuthGuard,
    JwtModule,
  ],
})
export class AuthModule {}