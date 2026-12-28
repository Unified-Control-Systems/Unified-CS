
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';

import { PermissionsGuard } from './permissions.guard.js';

describe('PermissionsGuard', () => {
  let guard: PermissionsGuard;

  const reflector = {
    getAllAndOverride: vi.fn(),
  };

  const authorizationService = {
    hasPermissions: vi.fn(),
    findDisabledModule: vi.fn(),
  };

  const authenticatedUser = {
    sub: 'user-1',
    organizationId: 'org-1',
  };

  const createContext = (user?: typeof authenticatedUser) => {
    const request = {
      user,
    };

    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
      getHandler: vi.fn(),
      getClass: vi.fn(),
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();

    guard = new PermissionsGuard(
      reflector as never,
      authorizationService as never,
    );
  });

  it.each([undefined, []])(
    'should reject routes that declare no permissions (%s)',
    async (metadata) => {
      reflector.getAllAndOverride.mockReturnValue(metadata);

      await expect(
        guard.canActivate(createContext(authenticatedUser) as never),
      ).rejects.toThrow(ForbiddenException);

      expect(
        authorizationService.hasPermissions,
      ).not.toHaveBeenCalled();
    },
  );

  it('should reject requests without authenticated user context', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      'users.read',
    ]);

    await expect(
      guard.canActivate(
        createContext() as never,
      ),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should allow a user with all required permissions', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      'users.read',
      'users.create',
    ]);

    authorizationService.hasPermissions.mockResolvedValue(
      true,
    );

    const result = await guard.canActivate(
      createContext(authenticatedUser) as never,
    );

    expect(result).toBe(true);

    expect(
      authorizationService.hasPermissions,
    ).toHaveBeenCalledWith(
      authenticatedUser,
      ['users.read', 'users.create'],
    );
  });

  it('should reject a user without the required permission', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      'users.delete',
    ]);

    authorizationService.hasPermissions.mockResolvedValue(
      false,
    );

    await expect(
      guard.canActivate(
        createContext(authenticatedUser) as never,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should reject requests with incomplete user context', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      'users.read',
    ]);

    const context = createContext({
      sub: 'user-1',
      organizationId: '',
    });

    await expect(
      guard.canActivate(context as never),
    ).rejects.toThrow(UnauthorizedException);

    expect(
      authorizationService.hasPermissions,
    ).not.toHaveBeenCalled();
  });
});
