import { describe, expect, it } from 'vitest';

import { Prisma } from '../../generated/prisma/client.js';
import { describeDatabaseError } from './database-errors.js';

const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('internal detail', {
    code,
    clientVersion: 'test',
    meta,
  });

describe('describeDatabaseError', () => {
  it('names the record and the field of a duplicate', () => {
    const answer = describeDatabaseError(
      prismaError('P2002', {
        modelName: 'Product',
        driverAdapterError: {
          cause: { constraint: { index: 'Product_organizationId_sku_key' } },
        },
      }),
      false,
    );
    expect(answer?.getStatus()).toBe(409);
    expect(answer?.message).toBe('Another product already has this SKU');
  });

  it('works without details', () => {
    expect(describeDatabaseError(prismaError('P2002'), false)?.message).toBe(
      'Another record already has this value',
    );
  });

  it('tells a deletion apart from a missing reference', () => {
    const error = prismaError('P2003', { modelName: 'SalesOrder' });
    expect(describeDatabaseError(error, true)?.message).toContain(
      'This sales order is used by other records',
    );
    expect(describeDatabaseError(error, false)?.message).toContain(
      'no longer exists',
    );
  });

  it('leaves faults of the server alone', () => {
    expect(describeDatabaseError(prismaError('P1001'), false)).toBeNull();
    expect(describeDatabaseError(new Error('bug'), false)).toBeNull();
  });
});
