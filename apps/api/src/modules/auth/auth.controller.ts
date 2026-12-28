import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import { RateLimit } from '../../common/rate-limit/rate-limit.decorator.js';
import { LOGIN_RATE_LIMITS, REFRESH_RATE_LIMITS } from './auth.rate-limits.js';
import { AuthService } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { LogoutDto } from './dto/logout.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import {
  AuthenticatedUser,
  JwtAuthGuard,
} from './guards/jwt-auth.guard.js';
import { getRequestContext } from './request-context.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
  ) {}

  @Post('login')
  @RateLimit(...LOGIN_RATE_LIMITS)
  async login(@Body() loginDto: LoginDto, @Req() request: Request) {
    return this.authService.login(loginDto, getRequestContext(request));
  }

  @Post('refresh')
  @RateLimit(...REFRESH_RATE_LIMITS)
  async refresh(
    @Body() refreshTokenDto: RefreshTokenDto,
    @Req() request: Request,
  ) {
    return this.authService.refresh(
      refreshTokenDto,
      getRequestContext(request),
    );
  }

  @Post('logout')
  async logout(@Body() logoutDto: LogoutDto, @Req() request: Request) {
    return this.authService.logout(logoutDto, getRequestContext(request));
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getCurrentUser(
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      userId: request.user.sub,
      organizationId: request.user.organizationId,
    };
  }
}