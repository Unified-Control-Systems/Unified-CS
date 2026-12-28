import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator.js';
import {
  CHANGE_PASSWORD_RATE_LIMITS,
  FORGOT_PASSWORD_RATE_LIMITS,
  ONE_TIME_TOKEN_RATE_LIMITS,
  REGISTER_RATE_LIMITS,
  RESEND_VERIFICATION_RATE_LIMITS,
} from './auth.rate-limits.js';
import { AccountService } from './account.service.js';
import { AccountIdentifierDto } from './dto/account-identifier.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import {
  AcceptInvitationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/one-time-token.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { AuthenticatedUser, JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { getRequestContext } from './request-context.js';
import { SessionsService } from './sessions.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('auth')
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly sessions: SessionsService,
  ) {}

  @Post('register')
  @RateLimit(...REGISTER_RATE_LIMITS)
  register(@Body() dto: RegisterDto, @Req() request: Request) {
    return this.accounts.register(dto, getRequestContext(request));
  }

  @Post('verify-email')
  @RateLimit(...ONE_TIME_TOKEN_RATE_LIMITS)
  @HttpCode(200)
  verifyEmail(@Body() dto: VerifyEmailDto, @Req() request: Request) {
    return this.accounts.verifyEmail(dto, getRequestContext(request));
  }

  @Post('resend-verification')
  @RateLimit(...RESEND_VERIFICATION_RATE_LIMITS)
  @HttpCode(202)
  resendVerification(
    @Body() dto: AccountIdentifierDto,
    @Req() request: Request,
  ) {
    return this.accounts.resendVerification(dto, getRequestContext(request));
  }

  @Post('forgot-password')
  @RateLimit(...FORGOT_PASSWORD_RATE_LIMITS)
  @HttpCode(202)
  forgotPassword(@Body() dto: AccountIdentifierDto, @Req() request: Request) {
    return this.accounts.forgotPassword(dto, getRequestContext(request));
  }

  @Post('reset-password')
  @RateLimit(...ONE_TIME_TOKEN_RATE_LIMITS)
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto, @Req() request: Request) {
    return this.accounts.resetPassword(dto, getRequestContext(request));
  }

  @Post('accept-invitation')
  @RateLimit(...ONE_TIME_TOKEN_RATE_LIMITS)
  @HttpCode(200)
  acceptInvitation(@Body() dto: AcceptInvitationDto, @Req() request: Request) {
    return this.accounts.acceptInvitation(dto, getRequestContext(request));
  }

  @Post('change-password')
  @HttpCode(200)
  // Decorators apply bottom-up: JwtAuthGuard identifies the user first.
  @RateLimit(...CHANGE_PASSWORD_RATE_LIMITS)
  @UseGuards(JwtAuthGuard)
  changePassword(
    @Body() dto: ChangePasswordDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounts.changePassword(
      request.user,
      dto,
      getRequestContext(request),
    );
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  listSessions(@Req() request: AuthenticatedRequest) {
    return this.sessions.list(request.user);
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  revokeOtherSessions(@Req() request: AuthenticatedRequest) {
    return this.sessions.revokeOthers(request.user, getRequestContext(request));
  }

  @Delete('sessions/:id')
  @UseGuards(JwtAuthGuard)
  revokeSession(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.sessions.revoke(request.user, id, getRequestContext(request));
  }
}
