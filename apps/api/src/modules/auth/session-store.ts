import type { Prisma } from '../../generated/prisma/client.js';

interface LockedUser {
  passwordHash: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'INVITED';
  isActive: boolean;
  organizationIsActive: boolean;
}

/**
 * Locks the user row and returns its current state. Everything that creates or
 * revokes sessions takes this lock first. Without it, "revoke all" could miss
 * a session that a login or a rotation is inserting at the same moment.
 */
export async function lockUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<LockedUser | null> {
  const rows = await tx.$queryRaw<LockedUser[]>`
    SELECT u."passwordHash",
           u."status"::text AS "status",
           u."isActive",
           o."isActive" AS "organizationIsActive"
    FROM "User" u
    JOIN "Organization" o ON o."id" = u."organizationId"
    WHERE u."id" = ${userId}::uuid
    FOR NO KEY UPDATE OF u`;

  return rows[0] ?? null;
}

/** Revokes the user's live sessions, narrowed by `filter`. Returns how many. */
export async function revokeSessions(
  tx: Prisma.TransactionClient,
  userId: string,
  filter: { familyId?: string | { not: string } } = {},
): Promise<number> {
  const { count } = await tx.session.updateMany({
    where: { userId, revokedAt: null, ...filter },
    data: { revokedAt: new Date() },
  });

  return count;
}
