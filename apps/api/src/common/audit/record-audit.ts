import type { Prisma } from '../../generated/prisma/client.js';

interface Actor {
  sub: string;
  organizationId: string;
}

/** Changed values that are kept. Of the others only the name is, for privacy. */
const KEPT_VALUES = new Set(['status', 'stage', 'isActive', 'isCompleted']);
const IGNORED = new Set(['updatedAt', 'completedAt']);

/**
 * Writes an audit entry such as LEAD_CREATED. Call in the transaction that
 * makes the change, so that neither can exist without the other.
 */
export async function recordAudit(
  tx: Prisma.TransactionClient,
  actor: Actor,
  entity: string,
  event: string,
  entityId: string,
  metadata: Prisma.InputJsonObject = {},
): Promise<void> {
  const prefix = entity.replace(/(?<=.)[A-Z]/g, '_$&').toUpperCase();
  await tx.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      userId: actor.sub,
      action: `${prefix}_${event}`,
      entity,
      entityId,
      metadata,
    },
  });
}

/** Records which fields an update changed, or nothing if none did. */
export async function recordUpdate(
  tx: Prisma.TransactionClient,
  actor: Actor,
  entity: string,
  before: { id: string },
  after: { id: string },
  metadata: Prisma.InputJsonObject = {},
  event = 'UPDATED',
): Promise<void> {
  const [old, now] = [before, after].map(
    (row) =>
      JSON.parse(JSON.stringify(row)) as Record<string, Prisma.InputJsonValue>,
  );
  const changed = Object.keys(old).filter(
    (key) =>
      key in now &&
      !IGNORED.has(key) &&
      JSON.stringify(old[key]) !== JSON.stringify(now[key]),
  );
  if (changed.length === 0) return;

  const kept = changed.filter((key) => KEPT_VALUES.has(key));
  await recordAudit(tx, actor, entity, event, before.id, {
    ...metadata,
    changed,
    ...Object.fromEntries(
      kept.map((key) => [key, { from: old[key], to: now[key] }]),
    ),
  });
}
