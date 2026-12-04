#!/usr/bin/env node

/**
 * Uptime & queue health monitor for Unified-CS API.
 * Polls /api/v1/health/details and sends an alert payload to ALERT_WEBHOOK_URL
 * if the endpoint is unreachable, degraded, or exceeds the failed queue job threshold.
 */

const healthUrl =
  process.env.API_HEALTH_URL || 'http://127.0.0.1:4000/api/v1/health/details';
const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
const failedThreshold = Number(process.env.ALERT_FAILED_JOB_THRESHOLD || 25);

async function sendAlert(payload) {
  console.error(JSON.stringify({ level: 'error', ...payload }));
  if (!webhookUrl) return;

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'ALERT_DELIVERY_FAILED',
        message: err instanceof Error ? err.message : 'Unknown error',
      }),
    );
  }
}

async function main() {
  try {
    const response = await fetch(healthUrl, {
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      await sendAlert({
        event: 'API_HEALTH_HTTP_ERROR',
        url: healthUrl,
        statusCode: response.status,
        timestamp: new Date().toISOString(),
      });
      process.exit(1);
    }

    const body = await response.json();
    const unhealthyDeps =
      body.status !== 'ok' ||
      body.database !== 'connected' ||
      body.redis !== 'connected';

    const bloatedQueues = Array.isArray(body.queues)
      ? body.queues.filter((q) => Number(q?.counts?.failed ?? 0) >= failedThreshold)
      : [];

    if (unhealthyDeps || bloatedQueues.length > 0) {
      await sendAlert({
        event: 'API_HEALTH_DEGRADED',
        url: healthUrl,
        status: body.status,
        database: body.database,
        redis: body.redis,
        bloatedQueues,
        timestamp: new Date().toISOString(),
      });
      process.exit(1);
    }

    console.log(
      JSON.stringify({
        level: 'info',
        event: 'API_HEALTH_OK',
        url: healthUrl,
        uptimeSeconds: body.uptimeSeconds,
        memory: body.memory,
        queues: body.queues,
        timestamp: new Date().toISOString(),
      }),
    );
  } catch (err) {
    await sendAlert({
      event: 'API_UNREACHABLE',
      url: healthUrl,
      message: err instanceof Error ? err.message : 'Unknown error',
      timestamp: new Date().toISOString(),
    });
    process.exit(1);
  }
}

void main();
