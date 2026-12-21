const WEAK_SECRET_VALUES = new Set([
  "changeme",
  "secret",
  "password",
  "123456",
  "default",
  "test",
  "dev",
  "admin",
]);

export function isWeakSecret(value, minLength = 16) {
  const s = String(value || "").trim();
  if (!s) return true;
  if (s.length < minLength) return true;
  if (WEAK_SECRET_VALUES.has(s.toLowerCase())) return true;
  return false;
}

/**
 * Validates security-sensitive environment variables for Shaivik Payments.
 * Never logs or returns secret values.
 */
export function validatePaymentEnvironment(env = process.env) {
  const isProd = String(env.NODE_ENV || "").toLowerCase() === "production";
  const errors = [];
  const warnings = [];

  const encSecret = env.API_KEY_ENCRYPTION_SECRET || env.AGENT_TOOL_ENCRYPTION_KEY || "";
  if (!encSecret) {
    (isProd ? errors : warnings).push("API_KEY_ENCRYPTION_SECRET is not configured.");
  } else if (isWeakSecret(encSecret, 24)) {
    (isProd ? errors : warnings).push("API_KEY_ENCRYPTION_SECRET is weak or shorter than 24 characters.");
  }

  const jwtSecret = env.JWT_SECRET || env.ACCESS_TOKEN_SECRET || "";
  if (jwtSecret && isWeakSecret(jwtSecret, 24)) {
    (isProd ? errors : warnings).push("JWT secret is weak or shorter than 24 characters.");
  }

  const payBaseUrl = String(env.SHAIVIK_PAY_BASE_URL || "").trim();
  if (isProd) {
    if (!payBaseUrl) {
      errors.push("SHAIVIK_PAY_BASE_URL must be configured in production.");
    } else if (!payBaseUrl.startsWith("https://")) {
      errors.push("SHAIVIK_PAY_BASE_URL must use HTTPS in production.");
    } else if (/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(payBaseUrl)) {
      errors.push("SHAIVIK_PAY_BASE_URL must not point to localhost in production.");
    }
  } else if (!payBaseUrl) {
    warnings.push("SHAIVIK_PAY_BASE_URL is not set; using FRONTEND_URL or localhost fallback in non-production.");
  }

  const retentionDays = {
    webhookRawPayloadDays: Number(env.PAYMENT_WEBHOOK_RETENTION_DAYS || 90),
    clientWebhookAttemptDays: Number(env.PAYMENT_CLIENT_WEBHOOK_RETENTION_DAYS || 90),
    securityAlertDays: Number(env.PAYMENT_ALERT_RETENTION_DAYS || 180),
  };

  return {
    ok: errors.length === 0,
    environment: isProd ? "production" : env.NODE_ENV || "development",
    errors,
    warnings,
    retentionPolicy: retentionDays,
  };
}
