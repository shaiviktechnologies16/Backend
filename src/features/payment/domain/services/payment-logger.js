const REDACTED_KEY_PATTERN =
  /(secret|password|pin|cvv|cvc|pan|card|authorization|signature|apikey|api_key|keysecret|key_secret|clientsecret|client_secret|merchantkey|merchant_key|webhooksecret|webhook_secret|webhookusername|webhookpassword|token)/i;

function maskEmail(val) {
  const s = String(val || "");
  const at = s.indexOf("@");
  if (at <= 1) return "[REDACTED]";
  return `${s[0]}***${s.slice(at)}`;
}

function maskPhone(val) {
  const digits = String(val || "").replace(/\D/g, "");
  if (digits.length < 4) return "[REDACTED]";
  return `******${digits.slice(-4)}`;
}

function sanitizeValue(value, depth = 0) {
  if (depth > 3 || value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (REDACTED_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else if (/email/i.test(k) && typeof v === "string") {
        out[k] = maskEmail(v);
      } else if (/phone|mobile/i.test(k) && typeof v === "string") {
        out[k] = maskPhone(v);
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function logPaymentEvent(event, context = {}, level = "info") {
  if (process.env.NODE_ENV === "test") return;
  const entry = {
    timestamp: new Date().toISOString(),
    component: "shaivik-payments",
    level,
    event,
    ...sanitizeValue(context),
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
