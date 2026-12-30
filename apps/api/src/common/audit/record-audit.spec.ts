import { describe, expect, it, vi } from 'vitest';

import { Prisma } from '../../generated/prisma/client.js';
import { recordUpdate } from './record-audit.js';

describe('recordUpdate', () => {
  const actor = { sub: 'user', organizationId: 'org' };
  const record = async (before: object, after: object) => {
    const create = vi.fn();
    await recordUpdate(
      { auditLog: { create } } as never,
      actor,
      'FollowUp',
      { id: '1', ...before },
      { id: '1', ...after },
      { title: 'Call' },
    );
    return create.mock.calls[0]?.[0].data;
  };

  it('names the changed fields and keeps only the values of a state', async () => {
    expect(
      await record(
        { phone: '1', status: 'NEW', email: null, updatedAt: new Date(1) },
        { phone: '2', status: 'LOST', email: null, updatedAt: new Date(2) },
      ),
    ).toEqual({
      organizationId: 'org',
      userId: 'user',
      action: 'FOLLOW_UP_UPDATED',
      entity: 'FollowUp',
      entityId: '1',
      metadata: {
        title: 'Call',
        changed: ['phone', 'status'],
        status: { from: 'NEW', to: 'LOST' },
      },
    });
  });

  it('records nothing if the values stay the same', async () => {
    const day = '2027-01-01';
    expect(
      await record(
        { value: new Prisma.Decimal('10.00'), due: new Date(day) },
        { value: new Prisma.Decimal(10), due: new Date(day), customer: {} },
      ),
    ).toBeUndefined();
  });
});
