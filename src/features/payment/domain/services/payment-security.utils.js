import crypto from "crypto";

export function generatePaymentId() {
  return `pay_shv_${crypto.randomBytes(9).toString("hex")}`;
}

export function generateRefundId() {
  return `ref_shv_${crypto.randomBytes(8).toString("hex")}`;
}

export function generateMerchantCode() {
  return `mrc_shv_${crypto.randomBytes(6).toString("hex")}`;
}

export function generateAppApiKey(environment = "TEST") {
  const prefix = String(environment).toUpperCase() === "LIVE" ? "shv_live" : "shv_test";
  return `${prefix}_${crypto.randomBytes(12).toString("hex")}`;
}

export function generateAppSecret(prefix = "shv_sec") {
  return `${prefix}_${crypto.randomBytes(24).toString("hex")}`;
}

export function generateDeliveryId() {
  return `dlv_shv_${crypto.randomBytes(10).toString("hex")}`;
}

export function hashSecret(secret) {
  return crypto.createHash("sha256").update(String(secret || "")).digest("hex");
}

export function hashIp(ip) {
  const cleaned = String(ip || "").trim();
  if (!cleaned) return null;
  return crypto.createHash("sha256").update(cleaned).digest("hex");
}

export function computeIdempotencyPayloadHash({
  amount,
  currency,
  referenceId,
  paymentMethod,
} = {}) {
  const canonical = JSON.stringify({
    amount: roundMoney(amount),
    currency: String(currency || "INR").trim().toUpperCase(),
    referenceId: referenceId ? String(referenceId).trim() : null,
    paymentMethod: paymentMethod ? String(paymentMethod).trim().toUpperCase() : "UPI",
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function validateTimestampSkew(timestamp, maxSkewSeconds = 300) {
  if (!timestamp) return false;
  const num = Number(timestamp);
  const parsedMs = Number.isFinite(num)
    ? num > 1e12
      ? num
      : num * 1000
    : Date.parse(String(timestamp));
  if (!Number.isFinite(parsedMs)) return false;
  return Math.abs(Date.now() - parsedMs) <= maxSkewSeconds * 1000;
}

export function validatePaymentAmountPrecision(amount) {
  const str = String(amount ?? "").trim();
  if (!str) return false;
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) return false;
    return Math.abs(num * 100 - Math.round(num * 100)) < 1e-6;
  }
  return Number(str) > 0;
}

export function validateMetadataPayload(metadata, { maxBytes = 4096, maxDepth = 4 } = {}) {
  if (metadata === undefined || metadata === null) return true;
  if (typeof metadata !== "object" || Array.isArray(metadata)) return false;
  let bytes;
  try {
    bytes = Buffer.byteLength(JSON.stringify(metadata), "utf8");
  } catch {
    return false;
  }
  if (bytes > maxBytes) return false;

  const checkDepth = (val, depth) => {
    if (depth > maxDepth) return false;
    if (val && typeof val === "object") {
      for (const v of Object.values(val)) {
        if (!checkDepth(v, depth + 1)) return false;
      }
    }
    return true;
  };
  return checkDepth(metadata, 1);
}

export function verifySecretHash(secret, expectedHash) {
  if (!secret || !expectedHash) return false;
  const actual = Buffer.from(hashSecret(secret), "hex");
  const expected = /^[a-f\d]{64}$/i.test(String(expectedHash))
    ? Buffer.from(String(expectedHash), "hex")
    : Buffer.alloc(0);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function signShaivikWebhook(secret, timestamp, payloadString) {
  return crypto
    .createHmac("sha256", String(secret))
    .update(`${timestamp}.${payloadString}`)
    .digest("hex");
}

export function maskSecret(value) {
  const str = String(value || "");
  if (!str) return "";
  if (str.length <= 6) return "••••••";
  return `${str.slice(0, 4)}••••••${str.slice(-4)}`;
}

export function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return NaN;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function toMinorUnits(amount) {
  const rounded = roundMoney(amount);
  if (!Number.isFinite(rounded)) return NaN;
  return Math.round(rounded * 100);
}

export function isLocalOrPrivateHost(hostname) {
  let host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  // Unwrap IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1)
  if (host.startsWith("::ffff:")) host = host.slice(7);
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host === "metadata.google.internal" ||
    host === "metadata.goog" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return true;
  }
  // Reject integer / hex single-token IP obfuscation (e.g., 2130706433, 0x7f000001)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/.test(host)) return true;
  // IPv6 private (fc00::/7) and link-local (fe80::/10)
  if (/^(fc|fd|fe[89ab])[0-9a-f:]*:/i.test(host)) return true;
  if (/^127\./.test(host)) return true;
  if (/^0\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return true;
  return false;
}

export function normalizeOrigin(urlOrOrigin) {
  try {
    const parsed = new URL(String(urlOrOrigin).trim());
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isValidRedirectUrl(
  url,
  allowedOrigins = [],
  { environment = "TEST" } = {},
) {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (/^(javascript|data|file|ftp|vbscript):/i.test(trimmed)) return false;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return false;
  // Block userinfo bypass tricks like https://allowed.com@attacker.com
  if (parsed.username || parsed.password) return false;

  const isLive = String(environment).toUpperCase() === "LIVE";
  if (isLive && isLocalOrPrivateHost(parsed.hostname)) {
    return false;
  }
  if (isLive && parsed.protocol !== "https:") {
    return false;
  }

  const list = Array.isArray(allowedOrigins)
    ? allowedOrigins.map((o) => normalizeOrigin(o)).filter(Boolean)
    : [];

  if (list.length === 0) return false;
  return list.includes(parsed.origin.toLowerCase());
}

export function isValidWebhookTargetUrl(url, { environment = "TEST" } = {}) {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (/^(javascript|data|file|ftp|vbscript):/i.test(trimmed)) return false;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return false;
  if (parsed.username || parsed.password) return false;
  const isLive = String(environment).toUpperCase() === "LIVE";
  if (isLive && (parsed.protocol !== "https:" || isLocalOrPrivateHost(parsed.hostname))) {
    return false;
  }
  // Even in TEST, block cloud metadata endpoints
  const lowerHost = parsed.hostname.toLowerCase();
  if (lowerHost === "169.254.169.254" || lowerHost === "metadata.google.internal") {
    return false;
  }
  return true;
}

export function appendPaymentIdToUrl(baseUrl, paymentId) {
  const parsed = new URL(baseUrl);
  parsed.searchParams.set("paymentId", paymentId);
  return parsed.toString();
}
