import type { PrismaService } from '../../common/database/prisma.service.js';

/**
 * Finds a user by email inside one organization. Registration stores addresses
 * in lower case, but older rows may not be, so the exact spelling wins and the
 * lower-case form is the fallback.
 */
export async function findUserByEmail(
  prisma: PrismaService,
  organizationId: string,
  email: string,
) {
  const user = await prisma.user.findFirst({
    where: { organizationId, email },
  });
  const normalized = email.toLowerCase();

  if (user || normalized === email) {
    return user;
  }

  return prisma.user.findFirst({
    where: { organizationId, email: normalized },
  });
}
