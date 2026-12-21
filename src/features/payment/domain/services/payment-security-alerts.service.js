import { logPaymentEvent } from "../services/payment-logger.js";

const DEFAULT_WINDOW_MS = 10 * 60 * 1000;

const ALERT_THRESHOLDS = Object.freeze({
  invalid_webhook_signature: 5,
  invalid_api_credentials: 5,
  credential_rotation: 3,
  provider_auth_failed: 2,
  amount_mismatch: 1,
  webhook_replay: 3,
  reconciliation_mismatch: 1,
  unusual_refund_volume: 1,
  failed_attempts_burst: 10,
});

export class PaymentSecurityAlertService {
  #buckets = new Map();

  record(eventType, context = {}) {
    const now = Date.now();
    const bucketKey = `${eventType}:${context.applicationId || context.provider || "global"}`;
    const list = (this.#buckets.get(bucketKey) || []).filter(
      (ts) => now - ts <= DEFAULT_WINDOW_MS,
    );
    list.push(now);
    this.#buckets.set(bucketKey, list);

    const threshold = ALERT_THRESHOLDS[eventType] || 5;
    if (list.length >= threshold) {
      logPaymentEvent(
        `security.alert.${eventType}`,
        {
          ...context,
          occurrences: list.length,
          windowSeconds: DEFAULT_WINDOW_MS / 1000,
          severity: threshold === 1 ? "critical" : "high",
        },
        "warn",
      );
      return { alerted: true, occurrences: list.length, eventType };
    }
    return { alerted: false, occurrences: list.length, eventType };
  }

  getSummary() {
    const summary = {};
    const now = Date.now();
    for (const [key, list] of this.#buckets.entries()) {
      const recent = list.filter((ts) => now - ts <= DEFAULT_WINDOW_MS);
      if (recent.length > 0) {
        const eventType = key.split(":")[0];
        summary[eventType] = (summary[eventType] || 0) + recent.length;
      }
    }
    return summary;
  }
}
