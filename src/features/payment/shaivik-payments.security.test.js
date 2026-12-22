import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { ShaivikPaymentsService } from "./application/services/shaivik-payments.service.js";
import {
  isLocalOrPrivateHost,
  isValidRedirectUrl,
  isValidWebhookTargetUrl,
  validateMetadataPayload,
  validatePaymentAmountPrecision,
  validateTimestampSkew,
} from "./domain/services/payment-security.utils.js";
import { assertValidPaymentTransition } from "./domain/services/payment-state-machine.js";
import { PAYMENT_STATUSES } from "./domain/constants/payment-statuses.js";
import { PAYMENT_PERMISSIONS } from "./domain/constants/payment-permissions.js";
import { requirePaymentPermission, requireRecentAuth } from "./presentation/routes/shaivik-payments.routes.js";
import { isWeakSecret, validatePaymentEnvironment } from "./infrastructure/services/payment-env-validator.js";
import { logPaymentEvent } from "./domain/services/payment-logger.js";
import { PhonePeUpiProvider } from "./infrastructure/providers/phonepe-upi.provider.js";
import { CashfreeUpiProvider } from "./infrastructure/providers/cashfree-upi.provider.js";
import {
  PaytmUpiProvider,
  generatePaytmChecksum,
} from "./infrastructure/providers/paytm-upi.provider.js";
import { RazorpayPaymentProvider } from "./infrastructure/providers/razorpay-payment.provider.js";

function createSecurityTestEnv() {
  const merchants = new Map();
  const applications = new Map();
  const providerConfigs = new Map();
  const payments = new Map();
  const transactions = [];
  const refunds = [];
  const webhookEvents = new Map();
  const clientWebhooks = new Map();
  const auditLogs = [];
  const webhookCalls = [];
  let seq = 1;
  const uid = () => `sec-uuid-${seq++}`;

  const encryption = {
    encrypt: (v) => `enc:${v}`,
    decrypt: (v) => String(v || "").replace(/^enc:/, ""),
  };

  const repo = {
    createMerchant: async (d) => {
      const m = { id: uid(), ...d, createdAt: new Date() };
      merchants.set(m.id, m);
      return m;
    },
    findMerchantById: async (id) => merchants.get(id) || null,
    listMerchants: async () => [...merchants.values()],
    updateMerchant: async (id, d) => {
      const m = { ...merchants.get(id), ...d };
      merchants.set(id, m);
      return m;
    },
    createApplication: async (d) => {
      const a = { id: uid(), secretVersion: 1, ...d, createdAt: new Date() };
      applications.set(a.id, a);
      return a;
    },
    findApplicationById: async (id) => applications.get(id) || null,
    findApplicationByApiKey: async (k) =>
      [...applications.values()].find((a) => a.apiKey === k) || null,
    listApplications: async () => [...applications.values()],
    updateApplication: async (id, d) => {
      const a = { ...applications.get(id), ...d };
      applications.set(id, a);
      return a;
    },
    findProviderConfig: async ({ applicationId, provider, environment }) =>
      [...providerConfigs.values()].find(
        (c) =>
          c.applicationId === applicationId &&
          (!provider || c.provider === provider) &&
          (!environment || c.environment === environment),
      ) || null,
    findPrimaryProviderConfig: async (applicationId) =>
      [...providerConfigs.values()].find((c) => c.applicationId === applicationId && c.isActive) || null,
    updateProviderConfigById: async (id, d) => {
      for (const [k, v] of providerConfigs.entries()) {
        if (v.id === id) {
          const updated = { ...v, ...d };
          providerConfigs.set(k, updated);
          return updated;
        }
      }
      return null;
    },
    listProviderConfigs: async (filter = {}) =>
      [...providerConfigs.values()].filter(
        (c) =>
          (!filter.applicationId || c.applicationId === filter.applicationId) &&
          (!filter.provider || c.provider === filter.provider),
      ),
    upsertProviderConfig: async ({ applicationId, provider, environment }, data) => {
      const key = `${applicationId}:${provider}:${environment}`;
      const existing = providerConfigs.get(key);
      const saved = { id: existing?.id || uid(), applicationId, provider, environment, ...existing, ...data };
      providerConfigs.set(key, saved);
      return saved;
    },
    createPayment: async (d) => {
      const p = { id: uid(), ...d, createdAt: new Date(), updatedAt: new Date() };
      payments.set(p.paymentId, p);
      return p;
    },
    findPaymentByPublicId: async (paymentId) => payments.get(paymentId) || null,
    findPaymentScoped: async ({ paymentId, applicationId, merchantId }) => {
      const p = payments.get(paymentId);
      if (!p) return null;
      if (applicationId && p.applicationId !== applicationId) return null;
      if (merchantId && p.merchantId !== merchantId) return null;
      return p;
    },
    findPaymentByIdempotencyKey: async (applicationId, key) =>
      [...payments.values()].find(
        (p) => p.applicationId === applicationId && p.idempotencyKey === key,
      ) || null,
    findPaymentByProviderOrderId: async (orderId) =>
      [...payments.values()].find((p) => p.providerOrderId === orderId) || null,
    findPaymentByReference: async (applicationId, ref) =>
      [...payments.values()].find((p) => p.applicationId === applicationId && p.referenceId === ref) || null,
    getDailyVolume: async ({ applicationId }) =>
      [...payments.values()]
        .filter((p) => p.applicationId === applicationId && !["FAILED", "CANCELLED", "EXPIRED"].includes(p.status))
        .reduce((s, p) => s + Number(p.amount || 0), 0),
    updatePaymentByPublicId: async (paymentId, d) => {
      const p = { ...payments.get(paymentId), ...d, updatedAt: new Date() };
      payments.set(paymentId, p);
      return p;
    },
    listPayments: async () => ({ items: [...payments.values()], total: payments.size }),
    createTransaction: async (d) => {
      const t = { id: uid(), ...d, createdAt: new Date() };
      transactions.push(t);
      return t;
    },
    listTransactionsForPayment: async (paymentId) => transactions.filter((t) => t.paymentId === paymentId),
    createAttempt: async (d) => ({ id: uid(), ...d }),
    listAttemptsForPayment: async () => [],
    listAllAttempts: async () => [],
    createRefund: async (d) => {
      const r = { id: uid(), ...d, createdAt: new Date() };
      refunds.push(r);
      return r;
    },
    listRefunds: async (filter = {}) => refunds.filter((r) => !filter.paymentId || r.paymentId === filter.paymentId),
    findWebhookEvent: async (provider, eventId) => webhookEvents.get(`${provider}:${eventId}`) || null,
    createWebhookEvent: async (d) => {
      const e = { id: uid(), ...d, receivedAt: new Date() };
      webhookEvents.set(`${d.provider}:${d.eventId}`, e);
      return e;
    },
    updateWebhookEvent: async (id, d) => {
      for (const [k, v] of webhookEvents.entries()) {
        if (v.id === id) {
          const updated = { ...v, ...d };
          webhookEvents.set(k, updated);
          return updated;
        }
      }
      return null;
    },
    listWebhookEvents: async () => [...webhookEvents.values()],
    createClientWebhook: async (d) => {
      const w = { id: uid(), ...d, createdAt: new Date() };
      clientWebhooks.set(w.id, w);
      return w;
    },
    updateClientWebhook: async (id, d) => {
      const w = { ...clientWebhooks.get(id), ...d };
      clientWebhooks.set(id, w);
      return w;
    },
    listClientWebhooks: async () => [...clientWebhooks.values()],
    createAuditLog: async (d) => {
      const a = { id: uid(), ...d, createdAt: new Date() };
      auditLogs.push(a);
      return a;
    },
    listAuditLogs: async () => [...auditLogs],
  };

  const factory = {
    create: ({ provider, credentials }) => ({
      providerName: provider,
      createPayment: async (input) => ({
        providerOrderId: `ord_${uid()}`,
        amount: input.amount,
        currency: input.currency,
        status: PAYMENT_STATUSES.INITIATED,
      }),
      verifyPayment: async ({ providerOrderId }) => ({
        verified: true,
        providerOrderId,
        providerPaymentId: `pay_${uid()}`,
        status: PAYMENT_STATUSES.SUCCESS,
        method: "UPI",
      }),
      verifyWebhook: async (rawBody, signature) => {
        const expected = crypto
          .createHmac("sha256", String(credentials?.webhookSecret || ""))
          .update(rawBody)
          .digest("hex");
        if (signature !== expected) {
          const err = new Error("Invalid signature");
          err.errorCode = "INVALID_WEBHOOK_SIGNATURE";
          throw err;
        }
        const parsed = JSON.parse(rawBody.toString("utf8"));
        return {
          eventId: parsed.id,
          eventType: parsed.event,
          shaivikStatus: PAYMENT_STATUSES.SUCCESS,
          providerOrderId: parsed.order_id,
          raw: parsed,
        };
      },
    }),
  };

  const service = new ShaivikPaymentsService({
    repository: repo,
    providerFactory: factory,
    encryptionService: encryption,
    checkoutBaseUrl: "https://pay.shaiviktechnologies.in",
    httpFetch: async (url, opts) => {
      webhookCalls.push({ url, opts });
      return { status: 200 };
    },
  });

  return { service, repo, auditLogs, webhookCalls };
}

test("SSRF defense blocks localhost, private ranges, IPv4-mapped IPv6, integer IPs, and cloud metadata endpoints", () => {
  for (const host of [
    "localhost",
    "127.0.0.1",
    "0.0.0.0",
    "::1",
    "::ffff:127.0.0.1",
    "10.0.0.5",
    "172.16.0.1",
    "192.168.1.10",
    "169.254.169.254",
    "metadata.google.internal",
    "2130706433",
    "0x7f000001",
    "fc00::1",
    "fe80::1",
  ]) {
    assert.equal(isLocalOrPrivateHost(host), true, `Expected ${host} to be blocked`);
  }
  assert.equal(isLocalOrPrivateHost("api.shaiviktechnologies.in"), false);
  assert.equal(isValidWebhookTargetUrl("http://169.254.169.254/latest/meta-data/", { environment: "TEST" }), false);
  assert.equal(isValidWebhookTargetUrl("http://metadata.google.internal/", { environment: "TEST" }), false);
  assert.equal(isValidWebhookTargetUrl("http://client.example.com/hook", { environment: "LIVE" }), false);
  assert.equal(isValidWebhookTargetUrl("https://client.example.com/hook", { environment: "LIVE" }), true);
});

test("redirect defense blocks subdomain spoofing, userinfo tricks, query tricks, and dangerous schemes", () => {
  const allowed = ["https://allowed.com"];
  assert.equal(isValidRedirectUrl("https://allowed.com/success", allowed, { environment: "LIVE" }), true);
  assert.equal(isValidRedirectUrl("https://allowed.com.attacker.com/x", allowed, { environment: "LIVE" }), false);
  assert.equal(isValidRedirectUrl("https://allowed.com@attacker.com/x", allowed, { environment: "LIVE" }), false);
  assert.equal(isValidRedirectUrl("https://attacker.com/?next=https://allowed.com", allowed, { environment: "LIVE" }), false);
  assert.equal(isValidRedirectUrl("javascript:alert(1)", allowed, { environment: "TEST" }), false);
  assert.equal(isValidRedirectUrl("data:text/html,hi", allowed, { environment: "TEST" }), false);
  assert.equal(isValidRedirectUrl("ftp://allowed.com/file", allowed, { environment: "TEST" }), false);
});

test("payment idempotency deduplicates retries and rejects payload mismatch with 409 IDEMPOTENCY_KEY_CONFLICT", async () => {
  const env = createSecurityTestEnv();
  const m = await env.service.createMerchant({ name: "Idem Corp" });
  const { application } = await env.service.createApplication({
    merchantId: m.id,
    name: "Idem App",
    environment: "TEST",
    clientWebhookUrl: "https://client.example.com/webhook",
  });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_t", keySecret: "sec_t", webhookSecret: "wh_1", isActive: true },
  });

  const p1 = await env.service.createPayment({
    application,
    idempotencyKey: "idem-order-1",
    input: { amount: 500, currency: "INR", referenceId: "ORD-1", paymentMethod: "UPI" },
  });
  const p2 = await env.service.createPayment({
    application,
    idempotencyKey: "idem-order-1",
    input: { amount: 500, currency: "INR", referenceId: "ORD-1", paymentMethod: "UPI" },
  });
  assert.equal(p1.paymentId, p2.paymentId);
  assert.equal(p2.duplicate, true);

  await assert.rejects(
    () =>
      env.service.createPayment({
        application,
        idempotencyKey: "idem-order-1",
        input: { amount: 999, currency: "INR", referenceId: "ORD-1", paymentMethod: "UPI" },
      }),
    (err) => err.errorCode === "IDEMPOTENCY_KEY_CONFLICT",
  );
});

test("enforces payment limits, decimal precision, and metadata size/depth limits", async () => {
  const env = createSecurityTestEnv();
  const m = await env.service.createMerchant({ name: "Limit Corp" });
  const { application } = await env.service.createApplication({
    merchantId: m.id,
    name: "Limit App",
    environment: "TEST",
  });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_t", keySecret: "sec_t", isActive: true },
  });

  assert.equal(validatePaymentAmountPrecision(10.123), false);
  assert.equal(validatePaymentAmountPrecision(-5), false);
  assert.equal(validatePaymentAmountPrecision(0), false);
  assert.equal(validatePaymentAmountPrecision(100.5), true);
  assert.equal(validateMetadataPayload({ a: "x".repeat(5000) }), false);
  assert.equal(validateMetadataPayload({ a: { b: { c: { d: { e: 1 } } } } }), false);

  await assert.rejects(
    () => env.service.createPayment({ application, input: { amount: 10.999 } }),
    (err) => err.errorCode === "INVALID_AMOUNT",
  );
  await assert.rejects(
    () => env.service.createPayment({ application, input: { amount: 250000 } }),
    (err) => err.errorCode === "PAYMENT_LIMIT_EXCEEDED",
  );
  await assert.rejects(
    () => env.service.createPayment({ application, input: { amount: 100, metadata: { blob: "z".repeat(5000) } } }),
    (err) => err.errorCode === "INVALID_METADATA",
  );
});

test("webhook secret rotation grace window accepts previous secret until expiry and client webhook includes X-Shaivik-Delivery", async () => {
  const env = createSecurityTestEnv();
  const m = await env.service.createMerchant({ name: "Grace Corp" });
  const { application } = await env.service.createApplication({
    merchantId: m.id,
    name: "Grace App",
    environment: "TEST",
    clientWebhookUrl: "https://client.example.com/hook",
  });
  const initialCfg = await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_t", keySecret: "sec_t", webhookSecret: "wh_old_secret_1234", isActive: true },
  });

  // Rotate provider webhook secret
  const rotatedCfg = await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { webhookSecret: "wh_new_secret_5678" },
  });
  assert.equal(rotatedCfg.secretVersion, initialCfg.secretVersion + 1);

  // Webhook signed with PREVIOUS secret passes during 24h grace window
  const rawOld = Buffer.from(JSON.stringify({ id: "evt_grace_1", event: "payment.captured", payload: { payment: { entity: { id: "pay_g1", order_id: "ord_none", amount: 10000, currency: "INR" } } } }));
  const oldSig = crypto.createHmac("sha256", "wh_old_secret_1234").update(rawOld).digest("hex");
  const res = await env.service.handleProviderWebhook({ provider: "RAZORPAY", rawBody: rawOld, signature: oldSig });
  assert.equal(res.status, "ignored");

  // Client webhook includes X-Shaivik-Delivery header
  const p = await env.service.createPayment({ application, input: { amount: 100, referenceId: "DLV-1" } });
  await env.service.confirmPayment(p.paymentId, { providerPaymentId: "pay_dlv_1" });
  const headers = env.webhookCalls[env.webhookCalls.length - 1].opts.headers;
  assert.match(headers["X-Shaivik-Delivery"], /^dlv_shv_/);
  assert.ok(headers["X-Shaivik-Signature"]);
  assert.ok(headers["X-Shaivik-Timestamp"]);
});

test("API credential rotation increments secretVersion, immediately invalidates old secret, and writes immutable audit logs", async () => {
  const env = createSecurityTestEnv();
  const m = await env.service.createMerchant({ name: "Rot Corp" });
  const created = await env.service.createApplication({
    merchantId: m.id,
    name: "Rot App",
    environment: "TEST",
  });
  const rotated = await env.service.rotateApplicationCredentials(created.application.id, {
    actorUserId: "admin-1",
  });
  assert.equal(rotated.credentials.secretVersion, 2);

  await assert.rejects(
    () => env.service.authenticateApplication(created.credentials.apiKey, created.credentials.apiSecret),
    (err) => err.errorCode === "INVALID_API_CREDENTIALS",
  );
  const authed = await env.service.authenticateApplication(
    rotated.credentials.apiKey,
    rotated.credentials.apiSecret,
    null,
    { clientIp: "203.0.113.10" },
  );
  assert.equal(authed.id, created.application.id);
  assert.ok(env.auditLogs.some((l) => l.action === "API_CREDENTIAL_ROTATED"));
  assert.ok(env.auditLogs.some((l) => l.action === "WEBHOOK_SECRET_ROTATED"));
});

test("production activation gate blocks LIVE activation until required security checks pass", async () => {
  const env = createSecurityTestEnv();
  const m = await env.service.createMerchant({ name: "Gate Corp" });
  const { application } = await env.service.createApplication({
    merchantId: m.id,
    name: "Gate App",
    environment: "TEST",
  });

  const blocked = await env.service.getProductionReadiness(application.id);
  assert.equal(blocked.status, "BLOCKED");
  await assert.rejects(
    () => env.service.updateApplication(application.id, { environment: "LIVE", isActive: true }),
    (err) => err.errorCode === "LIVE_ACTIVATION_BLOCKED",
  );

  // Satisfy all required checks
  await env.service.updateApplication(application.id, {
    allowedOrigins: ["https://merchant.example.com"],
    clientWebhookUrl: "https://merchant.example.com/webhooks/shaivik",
  });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_t", keySecret: "sec_t", webhookSecret: "wh_sec", isActive: true },
  });
  // Still BLOCKED until provider sandbox certified & 2FA policy satisfied & valid prod env
  const stillBlocked = await env.service.getProductionReadiness(application.id);
  assert.equal(stillBlocked.status, "BLOCKED");
  assert.equal(stillBlocked.checks.find((c) => c.key === "two_factor_policy").passed, false);
  assert.equal(stillBlocked.checks.find((c) => c.key === "provider_certified").passed, false);

  // When certification + 2FA flag + valid prod env are satisfied -> READY
  const prev2fa = process.env.PAYMENT_2FA_ENABLED;
  const prevRecentAuth = process.env.PAYMENT_ENFORCE_RECENT_AUTH;
  process.env.PAYMENT_2FA_ENABLED = "true";
  process.env.PAYMENT_ENFORCE_RECENT_AUTH = "true";
  env.service.twoFactorLoginChallengeEnabled = true;
  env.service.csrfProtectionEnabled = true;
  env.service.securityHeadersEnabled = true;
  env.service.rateLimitingEnabled = true;
  const cfg = await env.repo.findProviderConfig({ applicationId: application.id, provider: "RAZORPAY" });
  await env.repo.updateProviderConfigById(cfg.id, { certificationStatus: "SANDBOX_VALIDATED" });
  try {
    const ready = await env.service.getProductionReadiness(application.id);
    assert.equal(ready.status, "READY");
  } finally {
    if (prev2fa === undefined) delete process.env.PAYMENT_2FA_ENABLED;
    else process.env.PAYMENT_2FA_ENABLED = prev2fa;
    if (prevRecentAuth === undefined) delete process.env.PAYMENT_ENFORCE_RECENT_AUTH;
    else process.env.PAYMENT_ENFORCE_RECENT_AUTH = prevRecentAuth;
  }
});

test("cross-tenant isolation, RBAC permission guard, state machine reversals, and timestamp skew protection", async () => {
  const env = createSecurityTestEnv();
  const mA = await env.service.createMerchant({ name: "Tenant A" });
  const mB = await env.service.createMerchant({ name: "Tenant B" });
  const appA = (await env.service.createApplication({ merchantId: mA.id, name: "App A", environment: "TEST" })).application;
  const appB = (await env.service.createApplication({ merchantId: mB.id, name: "App B", environment: "TEST" })).application;

  await env.service.configureProvider({
    applicationId: appA.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_a", keySecret: "sec_a", isActive: true },
  });
  const payA = await env.service.createPayment({ application: appA, input: { amount: 200 } });

  // Cross-tenant read & refund blocked
  await assert.rejects(() => env.service.getPublicPayment(payA.paymentId, appB.id), (err) => err.errorCode === "PAYMENT_NOT_FOUND");
  await assert.rejects(() => env.service.createRefund({ paymentId: payA.paymentId, applicationIdScope: appB.id }), (err) => err.errorCode === "PAYMENT_NOT_FOUND");

  // RBAC guard
  const guard = requirePaymentPermission(PAYMENT_PERMISSIONS.REFUND_CREATE);
  let statusCode = 200;
  let nextCalled = false;
  guard({ user: { role: "WORKSPACE_USER", permissions: [PAYMENT_PERMISSIONS.VIEW] } }, { status: (c) => { statusCode = c; return { json: () => {} }; } }, () => { nextCalled = true; });
  assert.equal(statusCode, 403);
  assert.equal(nextCalled, false);

  guard({ user: { platformRole: "PLATFORM_ADMIN" } }, { status: () => ({ json: () => {} }) }, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  // State machine reversal blocked
  assert.throws(() => assertValidPaymentTransition(PAYMENT_STATUSES.REFUNDED, PAYMENT_STATUSES.SUCCESS));
  assert.throws(() => assertValidPaymentTransition(PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PROCESSING));
  assert.throws(() => assertValidPaymentTransition(PAYMENT_STATUSES.EXPIRED, PAYMENT_STATUSES.SUCCESS));

  // Timestamp skew protection
  assert.equal(validateTimestampSkew(new Date().toISOString(), 300), true);
  assert.equal(validateTimestampSkew(new Date(Date.now() - 10 * 60 * 1000).toISOString(), 300), false);
});

test("provider-specific webhook verification rejects tampered payloads for PhonePe, Cashfree, and Paytm", async () => {
  const pp = new PhonePeUpiProvider({ clientId: "c", clientSecret: "s", webhookUsername: "u", webhookPassword: "p" });
  await assert.rejects(
    () => pp.verifyWebhook(Buffer.from('{"event":"checkout.order.completed"}'), "wrong_hash"),
    (err) => err.errorCode === "INVALID_WEBHOOK_SIGNATURE",
  );

  const cf = new CashfreeUpiProvider({ clientId: "c", clientSecret: "s", webhookSecret: "wh" });
  await assert.rejects(
    () => cf.verifyWebhook(Buffer.from('{"type":"PAYMENT_SUCCESS_WEBHOOK"}'), "invalid_sig", "1700000000"),
    (err) => err.errorCode === "INVALID_WEBHOOK_SIGNATURE",
  );

  const key = "0123456789abcdef";
  const pt = new PaytmUpiProvider({ mid: "MID1", merchantKey: key });
  const bodyObj = { orderId: "O1", txnAmount: "100.00", resultInfo: { resultStatus: "TXN_SUCCESS" } };
  const sig = generatePaytmChecksum(JSON.stringify(bodyObj), key);
  const tampered = { ...bodyObj, txnAmount: "1.00" };
  await assert.rejects(
    () => pt.verifyWebhook(Buffer.from(JSON.stringify({ head: { signature: sig }, body: tampered })), sig),
    (err) => err.errorCode === "INVALID_WEBHOOK_SIGNATURE",
  );
});

test("requireRecentAuth enforces 15-minute re-authentication window cleanly", () => {
  const mw = requireRecentAuth({ windowMinutes: 15, enforce: true });
  const run = (user) => {
    let status = 200;
    let body = null;
    let nextCalled = false;
    mw(
      { user },
      { status: (c) => { status = c; return { json: (b) => { body = b; } }; } },
      () => { nextCalled = true; },
    );
    return { status, body, nextCalled };
  };

  const fresh = run({ iat: Math.floor(Date.now() / 1000) - 60 });
  assert.equal(fresh.nextCalled, true);

  const stale = run({ iat: Math.floor(Date.now() / 1000) - 20 * 60 });
  assert.equal(stale.nextCalled, false);
  assert.equal(stale.status, 401);
  assert.equal(stale.body?.errorCode, "RECENT_AUTH_REQUIRED");

  const missing = run({});
  assert.equal(missing.nextCalled, false);
  assert.equal(missing.body?.errorCode, "RECENT_AUTH_REQUIRED");
});

test("validatePaymentEnvironment rejects weak secrets and insecure production URLs without leaking secret values", () => {
  assert.equal(isWeakSecret("changeme"), true);
  assert.equal(isWeakSecret("password"), true);
  assert.equal(isWeakSecret("123456"), true);
  assert.equal(isWeakSecret("super_strong_random_key_at_least_24_chars!"), false);

  const badProd = validatePaymentEnvironment({
    NODE_ENV: "production",
    API_KEY_ENCRYPTION_SECRET: "changeme",
    SHAIVIK_PAY_BASE_URL: "http://localhost:3001",
  });
  assert.equal(badProd.ok, false);
  assert.ok(badProd.errors.length >= 2);
  assert.equal(badProd.errors.join(" ").includes("changeme"), false);

  const goodProd = validatePaymentEnvironment({
    NODE_ENV: "production",
    API_KEY_ENCRYPTION_SECRET: "A9x#kLm2PqRsT5vW8yZbN3cF6hJ0uD4e",
    SHAIVIK_PAY_BASE_URL: "https://pay.shaiviktechnologies.in",
  });
  assert.equal(goodProd.ok, true);
  assert.equal(goodProd.errors.length, 0);
});

test("logPaymentEvent redacts secrets, tokens, card data, and masks customer PII", () => {
  const prevEnv = process.env.NODE_ENV;
  const origLog = console.log;
  const captured = [];
  console.log = (line) => captured.push(line);
  process.env.NODE_ENV = "development";
  try {
    logPaymentEvent("security.test", {
      keySecret: "TOP_SECRET_1",
      clientSecret: "TOP_SECRET_2",
      merchantKey: "TOP_SECRET_3",
      webhookSecret: "TOP_SECRET_4",
      authorization: "Bearer SECRET_TOKEN",
      cvv: "999",
      pin: "1234",
      email: "rakesh@shaivik.in",
      phone: "9876543210",
    });
  } finally {
    console.log = origLog;
    process.env.NODE_ENV = prevEnv;
  }

  const output = captured.join("\n");
  for (const leak of ["TOP_SECRET_1", "TOP_SECRET_2", "TOP_SECRET_3", "TOP_SECRET_4", "SECRET_TOKEN", "999", "1234", "rakesh@shaivik.in", "9876543210"]) {
    assert.equal(output.includes(leak), false, `Log leaked sensitive value: ${leak}`);
  }
  assert.ok(output.includes("[REDACTED]"));
  assert.ok(output.includes("r***@shaivik.in"));
  assert.ok(output.includes("******3210"));
});
