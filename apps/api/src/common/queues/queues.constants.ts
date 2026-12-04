export const QUEUE_NAMES = {
  SYSTEM: 'system',
  NOTIFICATIONS: 'notifications',
  AUDIT: 'audit',
} as const;

export const SYSTEM_JOBS = {
  HEALTH_CHECK: 'system.health-check',
} as const;

export const NOTIFICATION_JOBS = {
  LOW_STOCK_ALERT: 'notifications.low-stock-alert',
  DOMAIN_NOTIFICATION: 'notifications.domain',
} as const;

export const AUDIT_JOBS = {
  RECORD_EVENT: 'audit.record-event',
} as const;
