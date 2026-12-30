import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIT_JOBS,
  NOTIFICATION_JOBS,
  QUEUE_NAMES,
  SYSTEM_JOBS,
} from './queues.constants.js';
import { QueuesService } from './queues.service.js';

describe('QueuesService', () => {
  const mockSystemQueue = {
    add: vi.fn(),
    getJobCounts: vi.fn(),
  };
  const mockNotificationsQueue = {
    add: vi.fn(),
    getJobCounts: vi.fn(),
  };
  const mockAuditQueue = {
    add: vi.fn(),
    getJobCounts: vi.fn(),
  };

  let service: QueuesService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new QueuesService(
      mockSystemQueue as never,
      mockNotificationsQueue as never,
      mockAuditQueue as never,
    );
  });

  it('enqueues system health-check, notification, and audit event jobs', async () => {
    mockSystemQueue.add.mockResolvedValue({ id: 'sys-1' });
    mockNotificationsQueue.add.mockResolvedValue({ id: 'notif-1' });
    mockAuditQueue.add.mockResolvedValue({ id: 'aud-1' });

    await service.enqueueSystemHealthCheck('unit-test');
    expect(mockSystemQueue.add).toHaveBeenCalledWith(
      SYSTEM_JOBS.HEALTH_CHECK,
      expect.objectContaining({ source: 'unit-test' }),
    );

    await service.enqueueDomainNotification({
      organizationId: 'org-1',
      userId: 'user-1',
      type: 'INFO',
      title: 'Title',
      message: 'Message',
    });
    expect(mockNotificationsQueue.add).toHaveBeenCalledWith(
      NOTIFICATION_JOBS.DOMAIN_NOTIFICATION,
      expect.objectContaining({ userId: 'user-1', title: 'Title' }),
    );

    await service.enqueueAuditEvent({
      organizationId: 'org-1',
      userId: 'user-1',
      action: 'SALES_ORDER_CONFIRMED',
      entity: 'SalesOrder',
      entityId: 'so-1',
      persist: false,
    });
    expect(mockAuditQueue.add).toHaveBeenCalledWith(
      AUDIT_JOBS.RECORD_EVENT,
      expect.objectContaining({ action: 'SALES_ORDER_CONFIRMED', persist: false }),
    );
  });

  it('returns job counts across all registered queues', async () => {
    const emptyCounts = {
      waiting: 0,
      active: 0,
      completed: 1,
      failed: 0,
      delayed: 0,
    };
    mockSystemQueue.getJobCounts.mockResolvedValue(emptyCounts);
    mockNotificationsQueue.getJobCounts.mockResolvedValue(emptyCounts);
    mockAuditQueue.getJobCounts.mockResolvedValue(emptyCounts);

    const stats = await service.getQueueStats();

    expect(stats.map((s) => s.name)).toEqual([
      QUEUE_NAMES.SYSTEM,
      QUEUE_NAMES.NOTIFICATIONS,
      QUEUE_NAMES.AUDIT,
    ]);
  });
});
