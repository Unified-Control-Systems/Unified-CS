export const QUEUE_NAMES = {
  SYSTEM: 'system',
  NOTIFICATIONS: 'notifications',
  AUDIT: 'audit',
  AUTH_MAIL: 'auth-mail',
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

export const AUTH_MAIL_JOBS = {
  SEND_LINK: 'auth-mail.send-link',
} as const;
