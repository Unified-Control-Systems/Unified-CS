import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service.js';

vi.mock('bcrypt', () => ({
  compare: vi.fn(),
}));

import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let authService: AuthService;

  const prisma = {
    organization: {
      findUnique: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    session: {
      create: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  };

  const audit = {
    record: vi.fn(),
    recordIn: vi.fn(),
  };

  const jwtService = {
    signAsync: vi.fn(),
  };

  const activeOrganization = {
    id: 'org-1',
    isActive: true,
  };

  const activeUser = {
    id: 'user-1',
    organizationId: 'org-1',
    email: 'admin@unified-cs.local',
    passwordHash: 'hashed-password',
    firstName: 'System',
    lastName: 'Administrator',
    status: 'ACTIVE',
    isActive: true,
  };

  const loginDto = {
    organizationSlug: 'demo-organization',
    email: 'admin@unified-cs.local',
    password: 'Admin@12345',
  };

  const activeSession = {
    id: 'session-old',
    familyId: 'family-1',
    ipAddress: '203.0.113.7',
    userAgent: 'Firefox',
    userId: activeUser.id,
    refreshTokenHash: 'old-hash',
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    user: {
      ...activeUser,
      organization: {
        isActive: true,
      },
    },
  };

  afterAll(() => vi.unstubAllEnvs());

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('JWT_ACCESS_SECRET', 'unit-test-secret-of-at-least-32-characters');

    prisma.organization.findUnique.mockResolvedValue(
      activeOrganization,
    );

    prisma.$transaction.mockImplementation(
      async (callback) => callback(prisma),
    );

    // The user row as re-read under the lock.
    prisma.$queryRaw.mockResolvedValue([
      {
        passwordHash: activeUser.passwordHash,
        status: 'ACTIVE',
        isActive: true,
        organizationIsActive: true,
      },
    ]);

    authService = new AuthService(
      prisma as never,
      jwtService as never,
      audit as never,
    );
  });

  describe('login', () => {
    it('should login with valid tenant and credentials', async () => {
      prisma.user.findFirst.mockResolvedValue(activeUser);

      vi.mocked(bcrypt.compare).mockImplementation(async () => true);

      prisma.user.update.mockResolvedValue(activeUser);

      prisma.session.create.mockResolvedValue({
        id: 'session-1',
      });

      jwtService.signAsync.mockResolvedValue('access-token');

      const result = await authService.login(loginDto);

      expect(result.accessToken).toBe('access-token');
      expect(result.refreshToken).toBeDefined();

      expect(result.user).toEqual({
        id: activeUser.id,
        email: activeUser.email,
        firstName: activeUser.firstName,
        lastName: activeUser.lastName,
        organizationId: activeUser.organizationId,
        status: activeUser.status,
      });

      expect(prisma.organization.findUnique).toHaveBeenCalledWith({
        where: {
          slug: 'demo-organization',
        },
        select: {
          id: true,
          isActive: true,
        },
      });

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          organizationId: 'org-1',
          email: 'admin@unified-cs.local',
        },
      });

      expect(bcrypt.compare).toHaveBeenCalledWith(
        'Admin@12345',
        'hashed-password',
      );

      expect(prisma.session.create).toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalled();
    });

    it('should reject an unknown organization', async () => {
      prisma.organization.findUnique.mockResolvedValue(null);

      await expect(
        authService.login(loginDto),
      ).rejects.toThrow('Invalid organization or credentials');

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(bcrypt.compare).not.toHaveBeenCalled();
    });

    it('should reject an inactive organization', async () => {
      prisma.organization.findUnique.mockResolvedValue({
        ...activeOrganization,
        isActive: false,
      });

      await expect(
        authService.login(loginDto),
      ).rejects.toThrow('Invalid organization or credentials');

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('should reject an unknown user inside the organization', async () => {
      prisma.user.findFirst.mockResolvedValue(null);

      await expect(
        authService.login(loginDto),
      ).rejects.toThrow('Invalid email or password');

      expect(bcrypt.compare).not.toHaveBeenCalled();
    });

    it('should reject an incorrect password', async () => {
      prisma.user.findFirst.mockResolvedValue(activeUser);
      vi.mocked(bcrypt.compare).mockImplementation(async () => false);

      await expect(
        authService.login(loginDto),
      ).rejects.toThrow('Invalid email or password');

      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('should reject an inactive user', async () => {
      prisma.user.findFirst.mockResolvedValue({
        ...activeUser,
        status: 'SUSPENDED',
      });

      vi.mocked(bcrypt.compare).mockImplementation(async () => true);

      await expect(
        authService.login(loginDto),
      ).rejects.toThrow('User account is not active');

      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('should reject a user whose isActive flag is false', async () => {
      prisma.user.findFirst.mockResolvedValue({
        ...activeUser,
        isActive: false,
      });

      vi.mocked(bcrypt.compare).mockImplementation(async () => true);

      await expect(
        authService.login(loginDto),
      ).rejects.toThrow('User account is not active');

      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('should scope the user lookup to the selected organization', async () => {
      prisma.organization.findUnique.mockResolvedValue({
        id: 'org-2',
        isActive: true,
      });

      prisma.user.findFirst.mockResolvedValue(null);

      await expect(
        authService.login({
          ...loginDto,
          organizationSlug: 'another-organization',
        }),
      ).rejects.toThrow('Invalid email or password');

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          organizationId: 'org-2',
          email: loginDto.email,
        },
      });
    });
  });

  describe('login: account state and audit', () => {
    beforeEach(() => {
      prisma.user.findFirst.mockResolvedValue(activeUser);
      vi.mocked(bcrypt.compare).mockImplementation(async () => true);
      jwtService.signAsync.mockResolvedValue('access-token');
    });

    it('should tell an unverified user with the right password to verify', async () => {
      prisma.user.findFirst.mockResolvedValue({
        ...activeUser,
        status: 'INVITED',
      });

      await expect(authService.login(loginDto)).rejects.toMatchObject({
        response: { code: 'EMAIL_NOT_VERIFIED' },
      });
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('should not reveal the unverified state without the right password', async () => {
      prisma.user.findFirst.mockResolvedValue({
        ...activeUser,
        status: 'INVITED',
      });
      vi.mocked(bcrypt.compare).mockImplementation(async () => false);

      await expect(authService.login(loginDto)).rejects.toThrow(
        'Invalid email or password',
      );
    });

    it('should reject when the password changes while it is being checked', async () => {
      prisma.$queryRaw.mockResolvedValue([
        {
          passwordHash: 'newer-hash',
          status: 'ACTIVE',
          isActive: true,
          organizationIsActive: true,
        },
      ]);

      await expect(authService.login(loginDto)).rejects.toThrow(
        'Invalid email or password',
      );
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('should bind the access token to the session it creates', async () => {
      await authService.login(loginDto, {
        ipAddress: '203.0.113.7',
        userAgent: 'Firefox',
      });

      const { sid } = jwtService.signAsync.mock.calls[0][0];
      expect(prisma.session.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          familyId: sid,
          ipAddress: '203.0.113.7',
          userAgent: 'Firefox',
        }),
      });
      expect(audit.recordIn).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'AUTH_LOGIN_SUCCEEDED',
          entityId: sid,
        }),
      );
    });

    it('should audit a failure without the submitted password', async () => {
      vi.mocked(bcrypt.compare).mockImplementation(async () => false);

      await expect(authService.login(loginDto)).rejects.toThrow();

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'AUTH_LOGIN_FAILED',
          userId: activeUser.id,
          metadata: { reason: 'WRONG_PASSWORD' },
        }),
      );
      expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
        loginDto.password,
      );
    });
  });

  describe('refresh', () => {
    beforeEach(() => {
      prisma.session.findFirst.mockResolvedValue(activeSession);

      prisma.session.updateMany.mockResolvedValue({
        count: 1,
      });

      prisma.session.create.mockResolvedValue({
        id: 'session-new',
      });

      prisma.$transaction.mockImplementation(
        async (callback) => callback(prisma),
      );

      jwtService.signAsync.mockResolvedValue('new-access-token');
    });

    it('should rotate a valid refresh token for an active organization', async () => {
      const result = await authService.refresh({
        refreshToken: 'a'.repeat(128),
      });

      expect(result.accessToken).toBe('new-access-token');
      expect(result.refreshToken).toBeDefined();

      expect(prisma.session.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            user: {
              include: {
                organization: {
                  select: {
                    isActive: true,
                  },
                },
              },
            },
          },
        }),
      );

      expect(prisma.session.updateMany).toHaveBeenCalled();
      expect(prisma.session.create).toHaveBeenCalled();
    });

    it('should keep the session identity across a rotation', async () => {
      await authService.refresh({ refreshToken: 'a'.repeat(128) });

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sid: 'family-1' }),
      );
      expect(prisma.session.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          familyId: 'family-1',
          ipAddress: '203.0.113.7',
          userAgent: 'Firefox',
        }),
      });
    });

    describe('presenting a token that was already rotated', () => {
      const rotatedSession = (secondsAgo: number) => ({
        familyId: 'family-1',
        userId: 'user-1',
        rotatedAt: new Date(Date.now() - secondsAgo * 1000),
        user: activeSession.user,
      });
      const refresh = () =>
        authService.refresh({ refreshToken: 'a'.repeat(128) });

      it('should return the same successor within the grace period', async () => {
        const first = await refresh();

        prisma.session.findFirst
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(rotatedSession(2))
          .mockResolvedValueOnce({ id: 'session-new' });
        prisma.session.create.mockClear();
        const second = await refresh();

        expect(second.refreshToken).toBe(first.refreshToken);
        expect(prisma.session.create).not.toHaveBeenCalled();
        expect(audit.recordIn).not.toHaveBeenCalled();
      });

      it('should refuse when the successor is no longer live', async () => {
        prisma.session.findFirst
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(rotatedSession(2))
          .mockResolvedValueOnce(null);

        await expect(refresh()).rejects.toThrow(
          'Invalid or expired refresh token',
        );
      });

      it('should end the session after the grace period', async () => {
        prisma.session.findFirst
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(rotatedSession(31));

        await expect(refresh()).rejects.toThrow(
          'Invalid or expired refresh token',
        );

        expect(prisma.session.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { userId: 'user-1', familyId: 'family-1', revokedAt: null },
          }),
        );
        expect(audit.recordIn).toHaveBeenCalledWith(
          prisma,
          expect.objectContaining({ action: 'AUTH_REFRESH_TOKEN_REUSED' }),
        );
      });
    });

    it('should reject an invalid refresh token', async () => {
      prisma.session.findFirst.mockResolvedValue(null);

      await expect(
        authService.refresh({
          refreshToken: 'a'.repeat(128),
        }),
      ).rejects.toThrow('Invalid or expired refresh token');
    });

    it('should reject a revoked or expired refresh token', async () => {
      prisma.session.findFirst.mockResolvedValue(null);

      await expect(
        authService.refresh({
          refreshToken: 'a'.repeat(128),
        }),
      ).rejects.toThrow('Invalid or expired refresh token');
    });

    it('should reject refresh for an inactive user', async () => {
      prisma.session.findFirst.mockResolvedValue({
        ...activeSession,
        user: {
          ...activeSession.user,
          isActive: false,
        },
      });

      await expect(
        authService.refresh({
          refreshToken: 'a'.repeat(128),
        }),
      ).rejects.toThrow('User or organization is inactive');

      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('should reject refresh for a suspended user', async () => {
      prisma.session.findFirst.mockResolvedValue({
        ...activeSession,
        user: {
          ...activeSession.user,
          status: 'SUSPENDED',
        },
      });

      await expect(
        authService.refresh({
          refreshToken: 'a'.repeat(128),
        }),
      ).rejects.toThrow('User or organization is inactive');

      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('should reject refresh for an inactive organization', async () => {
      prisma.session.findFirst.mockResolvedValue({
        ...activeSession,
        user: {
          ...activeSession.user,
          organization: {
            isActive: false,
          },
        },
      });

      await expect(
        authService.refresh({
          refreshToken: 'a'.repeat(128),
        }),
      ).rejects.toThrow('User or organization is inactive');

      expect(prisma.session.updateMany).not.toHaveBeenCalled();
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('should reject refresh when the session was already rotated', async () => {
      prisma.session.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        authService.refresh({
          refreshToken: 'a'.repeat(128),
        }),
      ).rejects.toThrow('Refresh token has already been used');

      expect(prisma.session.create).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    beforeEach(() => {
      prisma.session.findFirst.mockResolvedValue({
        familyId: 'family-1',
        userId: 'user-1',
        user: { organizationId: 'org-1' },
      });
    });

    it('should revoke an active session', async () => {
      prisma.session.updateMany.mockResolvedValue({
        count: 1,
      });

      const result = await authService.logout({
        refreshToken: 'a'.repeat(128),
      });

      expect(result).toEqual({
        message: 'Logout successful',
      });

      expect(prisma.session.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            revokedAt: null,
          }),
          data: expect.objectContaining({
            revokedAt: expect.any(Date),
          }),
        }),
      );
    });

    it('should reject an already revoked session', async () => {
      prisma.session.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        authService.logout({
          refreshToken: 'a'.repeat(128),
        }),
      ).rejects.toThrow('Invalid or already revoked refresh token');
    });
  });
});