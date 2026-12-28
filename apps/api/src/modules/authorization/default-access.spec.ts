import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERMISSIONS,
  DEFAULT_ROLES,
  permissionKey,
  permissionKeysForRole,
} from './default-access.js';

describe('default access', () => {
  it('has no duplicate permissions or roles', () => {
    const keys = DEFAULT_PERMISSIONS.map(permissionKey);
    const names = DEFAULT_ROLES.map(({ name }) => name);

    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(names).size).toBe(names.length);
  });

  it('gives ADMIN everything and resolves every other role', () => {
    const [admin, ...others] = DEFAULT_ROLES;

    expect(admin.name).toBe('ADMIN');
    expect(permissionKeysForRole(admin)).toHaveLength(
      DEFAULT_PERMISSIONS.length,
    );
    for (const role of others) {
      expect(permissionKeysForRole(role).length).toBeGreaterThan(0);
    }
  });

  it('rejects a role that refers to an unknown permission', () => {
    expect(() =>
      permissionKeysForRole({
        name: 'BROKEN',
        description: '',
        permissions: ['no.such'],
      }),
    ).toThrow('unknown permission no.such');
  });
});
