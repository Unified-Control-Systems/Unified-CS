import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../../common/database/prisma.service.js';

export interface AuthenticatedUser {
  sub: string;
  organizationId: string;
  /** The session (Session.familyId) that the token was issued for. */
  sid: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(request);

    if (!token) {
      throw new UnauthorizedException(
        'Authentication token is required',
      );
    }

    let payload: AuthenticatedUser;

    // 1. Verify the JWT separately.
    try {
      payload =
        await this.jwtService.verifyAsync<AuthenticatedUser>(token);
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired authentication token',
      );
    }

    // 2. Validate the identity claims before querying the database.
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      typeof payload.organizationId !== 'string' ||
      !payload.organizationId ||
      typeof payload.sid !== 'string' ||
      !payload.sid
    ) {
      throw new UnauthorizedException(
        'Invalid authentication identity',
      );
    }

    // 3. Confirm that the user and their organization are active and that the
    // session has not been revoked, so that both take effect at once instead
    // of when the token expires. The session check is an indexed subquery of
    // the lookup that was already here, not another round trip.
    // Database errors intentionally propagate instead of being
    // incorrectly reported as invalid credentials.
    const activeUser = await this.prisma.user.findFirst({
      where: {
        id: payload.sub,
        organizationId: payload.organizationId,
        isActive: true,
        status: 'ACTIVE',
        organization: {
          isActive: true,
        },
        sessions: {
          some: {
            familyId: payload.sid,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
        },
      },
      select: {
        id: true,
      },
    });

    if (!activeUser) {
      throw new UnauthorizedException(
        'User or organization is inactive or unavailable',
      );
    }

    // 4. Attach the verified identity to the request.
    request.user = payload;

    return true;
  }

  private extractToken(request: Request): string | undefined {
    const authorization = request.headers.authorization;

    if (!authorization) {
      return undefined;
    }

    const [type, token] = authorization.split(' ');

    if (type !== 'Bearer' || !token) {
      return undefined;
    }

    return token;
  }
}