import type {
  NotificationType,
  Prisma,
} from '../../generated/prisma/client.js';

interface Notice {
  type?: NotificationType;
  title: string;
  message: string;
  /** Where the web app shows the record. */
  link?: string;
}

/** Active users holding a permission through any role, or matching `user`. */
type Recipients =
  { permission: `${string}.${string}` } | { user: Prisma.UserWhereInput };

/**
 * Leaves a notice for each recipient, except the people in `except`: usually
 * whoever made the change. Call in the transaction that makes the change, so
 * that a change that fails tells nobody.
 */
export async function notify(
  tx: Prisma.TransactionClient,
  organizationId: string,
  to: Recipients & { except?: (string | null)[] },
  notice: Notice,
): Promise<void> {
  const users = await tx.user.findMany({
    where: {
      AND: [
        { organizationId, isActive: true, status: 'ACTIVE' },
        'user' in to ? to.user : holdsPermission(organizationId, to.permission),
      ],
    },
    select: { id: true },
  });
  const recipients = users.filter(({ id }) => !to.except?.includes(id));
  if (recipients.length === 0) return;

  await tx.notification.createMany({
    data: recipients.map(({ id }) => ({
      organizationId,
      userId: id,
      ...notice,
    })),
  });
}

function holdsPermission(
  organizationId: string,
  key: string,
): Prisma.UserWhereInput {
  const [resource, action] = key.split('.');
  return {
    roles: {
      some: {
        role: {
          organizationId,
          permissions: { some: { permission: { resource, action } } },
        },
      },
    },
  };
}
