
import { SetMetadata } from '@nestjs/common';

export const REQUIRED_PERMISSIONS_KEY =
  'required_permissions';

/**
 * Declare the permissions required to access
 * a controller or route.
 *
 * All declared permissions must be granted.
 */
export const RequirePermissions = (
  ...permissions: string[]
) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
