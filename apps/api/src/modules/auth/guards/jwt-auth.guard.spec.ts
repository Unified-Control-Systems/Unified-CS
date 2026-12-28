import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AuthenticatedUser,
  JwtAuthGuard,
} from './jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  const jwtService = {
    verifyAsync: vi.fn(),
  };

  const prisma = {
    user: {
      findFirst: vi.fn(),
    },
  };

  let guard: JwtAuthGuard;

  const payload: AuthenticatedUser = {
    sub: 'user-1',
    organizationId: 'org-1',
    sid: 'session-1',
  };

  const createContext = (authorization?: string) => {
    const request: {
      headers: {
        authorization?: string;
      };
      user?: AuthenticatedUser;
    } = {
      headers: {},
    };

    if (authorization) {
      request.headers.authorization = authorization;
    }

    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
      request,
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();

    guard = new JwtAuthGuard(
      jwtService as never,
      prisma as never,
    );

    prisma.user.findFirst.mockResolvedValue({
      id: 'user-1',
    });
  });

  it('should reject a request without a token', async () => {
    const context = createContext();

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow('Authentication token is required');

    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('should reject an invalid token', async () => {
    jwtService.verifyAsync.mockRejectedValue(
      new Error('invalid token'),
    );

    const context = createContext('Bearer invalid-token');

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow('Invalid or expired authentication token');

    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('should reject a token with malformed identity claims', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
    });

    const context = createContext('Bearer valid-token');

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow('Invalid authentication identity');

    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('should reject a token that is not bound to a session', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      organizationId: 'org-1',
    });

    const context = createContext('Bearer valid-token');

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow('Invalid authentication identity');

    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('should accept a valid token for an active user and organization', async () => {
    jwtService.verifyAsync.mockResolvedValue(payload);

    const context = createContext('Bearer valid-token');

    const result = await guard.canActivate(context as never);

    expect(result).toBe(true);
    expect(context.request.user).toEqual(payload);

    expect(jwtService.verifyAsync).toHaveBeenCalledWith(
      'valid-token',
    );

    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'user-1',
        organizationId: 'org-1',
        isActive: true,
        status: 'ACTIVE',
        organization: {
          isActive: true,
        },
        sessions: {
          some: {
            familyId: 'session-1',
            revokedAt: null,
            expiresAt: { gt: expect.any(Date) },
          },
        },
      },
      select: {
        id: true,
      },
    });
  });

  it('should reject an inactive or unavailable user', async () => {
    jwtService.verifyAsync.mockResolvedValue(payload);
    prisma.user.findFirst.mockResolvedValue(null);

    const context = createContext('Bearer valid-token');

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow(
      'User or organization is inactive or unavailable',
    );

    expect(context.request.user).toBeUndefined();
  });

  it('should reject a user belonging to an inactive organization', async () => {
    jwtService.verifyAsync.mockResolvedValue(payload);
    prisma.user.findFirst.mockResolvedValue(null);

    const context = createContext('Bearer valid-token');

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow(
      'User or organization is inactive or unavailable',
    );

    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organization: {
            isActive: true,
          },
        }),
      }),
    );
  });

  it('should propagate database errors instead of treating them as invalid tokens', async () => {
    jwtService.verifyAsync.mockResolvedValue(payload);

    prisma.user.findFirst.mockRejectedValue(
      new Error('Database unavailable'),
    );

    const context = createContext('Bearer valid-token');

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow('Database unavailable');
  });

  it('should reject a malformed authorization header', async () => {
    const context = createContext('Basic invalid-token');

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow('Authentication token is required');
  });
});