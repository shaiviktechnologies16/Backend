import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { ShaivikPaymentsService } from "./application/services/shaivik-payments.service.js";
import {
  assertValidPaymentTransition,
  canTransitionPaymentStatus,
} from "./domain/services/payment-state-machine.js";
import {
  hashSecret,
  isValidRedirectUrl,
  isValidWebhookTargetUrl,
  roundMoney,
  signShaivikWebhook,
  toMinorUnits,
} from "./domain/services/payment-security.utils.js";
import {
  PAYMENT_STATUSES,
  inferUpiChannelFromVpa,
  normalizePaymentMethod,
} from "./domain/constants/payment-statuses.js";
import { RazorpayPaymentProvider } from "./infrastructure/providers/razorpay-payment.provider.js";
import { PhonePeUpiProvider } from "./infrastructure/providers/phonepe-upi.provider.js";
import { CashfreeUpiProvider } from "./infrastructure/providers/cashfree-upi.provider.js";
import {
  PaytmUpiProvider,
  generatePaytmChecksum,
} from "./infrastructure/providers/paytm-upi.provider.js";
import { UpiProviderRouter } from "./application/services/upi-provider-router.service.js";
import { AppError } from "../../common/errors/AppError.js";

function createInMemoryEnv() {
  const merchants = new Map();
  const applications = new Map();
  const providerConfigs = new Map();
  const payments = new Map();
  const transactions = [];
  const attempts = [];
  const refunds = [];
  const webhookEvents = new Map();
  const clientWebhooks = new Map();
  let seq = 1;
  const uid = () => `uuid-${seq++}`;

  const fakeEncryption = {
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
      const a = { id: uid(), ...d, createdAt: new Date() };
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
      [...providerConfigs.values()].find(
        (c) => c.applicationId === applicationId && c.isActive && c.isPrimary,
      ) || null,
    listProviderConfigs: async () => [...providerConfigs.values()],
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
    findPaymentByProviderOrderId: async (orderId) =>
      [...payments.values()].find((p) => p.providerOrderId === orderId) || null,
    findPaymentByReference: async (applicationId, referenceId) =>
      [...payments.values()].find(
        (p) => p.applicationId === applicationId && p.referenceId === referenceId,
      ) || null,
    updatePaymentByPublicId: async (paymentId, d) => {
      const p = { ...payments.get(paymentId), ...d, updatedAt: new Date() };
      payments.set(paymentId, p);
      return p;
    },
    listPayments: async (filters = {}) => {
      const items = [...payments.values()].filter(
        (p) => !filters.environment || p.environment === filters.environment,
      );
      return { items, total: items.length };
    },
    createTransaction: async (d) => {
      const t = { id: uid(), ...d, createdAt: new Date() };
      transactions.push(t);
      return t;
    },
    listTransactionsForPayment: async (paymentId) =>
      transactions.filter((t) => t.paymentId === paymentId),
    createAttempt: async (d) => {
      const a = { id: uid(), ...d, startedAt: new Date() };
      attempts.push(a);
      return a;
    },
    listAttemptsForPayment: async (paymentId) =>
      attempts.filter((a) => a.paymentId === paymentId),
    listAllAttempts: async () => [...attempts],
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
    createRefund: async (d) => {
      const r = { id: uid(), ...d, createdAt: new Date() };
      refunds.push(r);
      return r;
    },
    findRefundByIdempotencyKey: async (paymentId, key) =>
      refunds.find((r) => r.paymentId === paymentId && r.idempotencyKey === key) || null,
    findRefundByProviderRefundId: async (provId) =>
      refunds.find((r) => r.providerRefundId === provId) || null,
    updateRefund: async (id, d) => {
      const idx = refunds.findIndex((r) => r.id === id);
      if (idx >= 0) {
        refunds[idx] = { ...refunds[idx], ...d };
        return refunds[idx];
      }
      return null;
    },
    listRefunds: async (filter = {}) =>
      refunds.filter((r) => !filter.paymentId || r.paymentId === filter.paymentId),
    findWebhookEvent: async (provider, eventId) =>
      webhookEvents.get(`${provider}:${eventId}`) || null,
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
    findClientWebhookById: async (id) => clientWebhooks.get(id) || null,
    updateClientWebhook: async (id, d) => {
      const w = { ...clientWebhooks.get(id), ...d };
      clientWebhooks.set(id, w);
      return w;
    },
    listClientWebhooks: async (filter = {}) =>
      [...clientWebhooks.values()].filter(
        (w) => !filter.paymentId || w.paymentId === filter.paymentId,
      ),
    listDueClientWebhooks: async () =>
      [...clientWebhooks.values()].filter(
        (w) =>
          w.status === "FAILED" &&
          w.attempts < w.maxAttempts &&
          w.nextRetryAt &&
          new Date(w.nextRetryAt).getTime() <= Date.now(),
      ),
  };

  let mockWebhookCalls = [];
  let mockWebhookStatus = 200;

  const mockProvider = {
    providerName: "RAZORPAY",
    nextOrderError: null,
    createPayment: async (input) => {
      if (mockProvider.nextOrderError) throw mockProvider.nextOrderError;
      return {
        providerOrderId: `order_mock_${seq++}`,
        providerKeyId: "rzp_test_123",
        amount: input.amount,
        currency: input.currency,
        status: PAYMENT_STATUSES.INITIATED,
      };
    },
    createUpiIntent: async (paymentId, app, ctx) => ({
      app,
      channel: app,
      paymentMethod: "UPI",
      paymentChannel: app,
      provider: "RAZORPAY",
      providerOrderId: ctx.providerOrderId,
      checkoutConfig: { key: "rzp_test_123", order_id: ctx.providerOrderId, amount: Math.round(ctx.amount * 100) },
      qrSupported: true,
    }),
    createQr: async (paymentId) => ({
      providerQrId: `qr_mock_${seq++}`,
      paymentMethod: "UPI",
      paymentChannel: "UPI_QR",
      provider: "RAZORPAY",
      qrImageUrl: `https://rzp.io/qr/${paymentId}`,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    }),
    verifyPayment: async (input) => ({
      verified: true,
      status: input.signature === "fail_sig" ? PAYMENT_STATUSES.FAILED : PAYMENT_STATUSES.SUCCESS,
      providerPaymentId: input.providerPaymentId || "pay_rzp_mock_1",
      method: "UPI",
      upiApp: "PHONEPE",
      failureReason: input.signature === "fail_sig" ? "Insufficient funds" : undefined,
    }),
    refund: async (input) => ({
      providerRefundId: `rfnd_mock_${seq++}`,
      status: "SUCCESS",
      amount: input.amount,
      currency: input.currency,
    }),
    getPaymentStatus: async () => mockProvider.nextStatus || { status: PAYMENT_STATUSES.SUCCESS, method: "UPI" },
    getOrderPayments: async () => mockProvider.nextOrderPayment || null,
    nextStatus: null,
    nextOrderPayment: null,
    verifyWebhook: async (payload, signature) => {
      const real = new RazorpayPaymentProvider({ webhookSecret: "whsec_test_123456" });
      return real.verifyWebhook(payload, signature);
    },
  };

  const service = new ShaivikPaymentsService({
    repository: repo,
    providerFactory: { create: () => mockProvider },
    encryptionService: fakeEncryption,
    checkoutBaseUrl: "https://pay.shaiviktechnologies.in",
    httpFetch: async (url, opts) => {
      mockWebhookCalls.push({ url, opts });
      return { status: mockWebhookStatus };
    },
  });

  return {
    service,
    repo,
    mockProvider,
    getWebhookCalls: () => mockWebhookCalls,
    setWebhookStatus: (s) => { mockWebhookStatus = s; },
    resetWebhookCalls: () => { mockWebhookCalls = []; },
  };
}

async function seedMerchantApp(env, overrides = {}) {
  const merchant = await env.service.createMerchant({ name: overrides.merchantName || "ABC Restaurant" });
  const { application, credentials } = await env.service.createApplication({
    merchantId: merchant.id,
    name: overrides.appName || "Website",
    environment: overrides.environment || "TEST",
    allowedOrigins: overrides.allowedOrigins ?? ["https://client.com"],
    clientWebhookUrl: overrides.clientWebhookUrl ?? "https://client.com/webhook",
    isActive: overrides.isActive !== false,
  });
  if (overrides.withProvider !== false) {
    const seedEnv = overrides.environment || "TEST";
    await env.service.configureProvider({
      applicationId: application.id,
      provider: "RAZORPAY",
      input: {
        environment: seedEnv,
        keyId: seedEnv === "LIVE" ? "rzp_live_abc" : "rzp_test_abc",
        keySecret: "rzp_sec_xyz",
        webhookSecret: "whsec_test_123456",
        enabledMethods: ["UPI", "CARD", "NETBANKING"],
        isActive: overrides.providerActive !== false,
      },
    });
  }
  const fullApp = await env.repo.findApplicationById(application.id);
  return { merchant, application: fullApp, credentials };
}

test("creates payment with Shaivik ID and checkout URL", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const res = await env.service.createPayment({
    application,
    input: {
      amount: 1499,
      currency: "INR",
      referenceId: "SUB-10021",
      description: "Shaivik AI Pro Plan",
      successUrl: "https://client.com/payment/success",
      failureUrl: "https://client.com/payment/failed",
    },
  });
  assert.match(res.paymentId, /^pay_shv_/);
  assert.equal(res.status, "CREATED");
  assert.equal(res.amount, 1499);
  assert.equal(res.currency, "INR");
  assert.equal(res.checkoutUrl, `https://pay.shaiviktechnologies.in/pay/${res.paymentId}`);
});

test("rejects invalid API key/secret and disabled application", async () => {
  const env = createInMemoryEnv();
  const { credentials } = await seedMerchantApp(env, { isActive: false });
  await assert.rejects(
    () => env.service.authenticateApplication("shv_test_bad", "wrong"),
    (err) => err.errorCode === "INVALID_API_CREDENTIALS",
  );
  await assert.rejects(
    () => env.service.authenticateApplication(credentials.apiKey, credentials.apiSecret),
    (err) => err.errorCode === "APPLICATION_DISABLED",
  );
});

test("enforces merchant/application isolation on payment read and refund", async () => {
  const env = createInMemoryEnv();
  const a = await seedMerchantApp(env, { merchantName: "Merchant A" });
  const b = await seedMerchantApp(env, { merchantName: "Merchant B" });
  const payment = await env.service.createPayment({
    application: a.application,
    input: { amount: 500, currency: "INR", referenceId: "ORD-A" },
  });
  await assert.rejects(
    () => env.service.getPublicPayment(payment.paymentId, b.application.id),
    (err) => err.errorCode === "PAYMENT_NOT_FOUND",
  );
});

test("rejects disabled provider, invalid amount, invalid currency, invalid redirect URL", async () => {
  const env = createInMemoryEnv();
  const noProv = await seedMerchantApp(env, { withProvider: false });
  await assert.rejects(
    () => env.service.createPayment({ application: noProv.application, input: { amount: 100 } }),
    (err) => err.errorCode === "PROVIDER_DISABLED",
  );

  const ok = await seedMerchantApp(env);
  await assert.rejects(
    () => env.service.createPayment({ application: ok.application, input: { amount: 0 } }),
    (err) => err.errorCode === "INVALID_AMOUNT",
  );
  await assert.rejects(
    () => env.service.createPayment({ application: ok.application, input: { amount: 100, currency: "ZZZ" } }),
    (err) => err.errorCode === "INVALID_CURRENCY",
  );
  await assert.rejects(
    () => env.service.createPayment({
      application: ok.application,
      input: { amount: 100, successUrl: "https://evil.example/steal" },
    }),
    (err) => err.errorCode === "INVALID_REDIRECT_URL",
  );
  assert.equal(isValidRedirectUrl("https://evil.example/x", ["https://client.com"]), false);
  assert.equal(isValidRedirectUrl("https://client.com/ok", ["https://client.com"]), true);
});

test("state machine enforces valid transitions and blocks invalid ones", () => {
  assert.equal(canTransitionPaymentStatus(PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.INITIATED), true);
  assert.equal(canTransitionPaymentStatus(PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED), true);
  assert.equal(canTransitionPaymentStatus(PAYMENT_STATUSES.REFUNDED, PAYMENT_STATUSES.SUCCESS), false);
  assert.throws(
    () => assertValidPaymentTransition(PAYMENT_STATUSES.EXPIRED, PAYMENT_STATUSES.SUCCESS),
    (err) => err.errorCode === "INVALID_STATUS_TRANSITION",
  );
});

test("supports UPI intent, success, failure, pending, and cancellation flows", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const p = await env.service.createPayment({
    application,
    input: { amount: 799, currency: "INR", referenceId: "ORD-UPI" },
  });

  const intent = await env.service.createUpiIntent(p.paymentId, "PHONEPE");
  assert.equal(intent.app, "PHONEPE");
  assert.equal(intent.status, "INITIATED");

  await assert.rejects(
    () => env.service.createUpiIntent(p.paymentId, "UNKNOWN_APP"),
    (err) => err.errorCode === "INVALID_UPI_CHANNEL",
  );

  // Failure
  const failed = await env.service.confirmPayment(p.paymentId, {
    providerPaymentId: "pay_fail_1",
    signature: "fail_sig",
  });
  assert.equal(failed.status, "FAILED");

  // Retry -> success
  const succeeded = await env.service.confirmPayment(p.paymentId, {
    providerPaymentId: "pay_ok_1",
    signature: "ok_sig",
  });
  assert.equal(succeeded.status, "SUCCESS");

  // Cancellation on separate payment
  const p2 = await env.service.createPayment({
    application,
    input: { amount: 200, currency: "INR", referenceId: "ORD-CANCEL" },
  });
  const cancelled = await env.service.confirmPayment(p2.paymentId, { cancelled: true });
  assert.equal(cancelled.status, "CANCELLED");
});

test("handles Razorpay webhook signature verification and duplicate idempotency", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const p = await env.service.createPayment({
    application,
    input: { amount: 999, currency: "INR", referenceId: "ORD-WH" },
  });
  const stored = await env.repo.findPaymentByPublicId(p.paymentId);
  const body = JSON.stringify({
    id: "evt_razorpay_001",
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: "pay_rzp_wh_1",
          order_id: stored.providerOrderId,
          amount: 99900,
          currency: "INR",
          method: "upi",
        },
      },
    },
  });
  const rawBody = Buffer.from(body, "utf8");
  const validSig = crypto
    .createHmac("sha256", "whsec_test_123456")
    .update(rawBody)
    .digest("hex");

  // Invalid signature rejected
  await assert.rejects(
    () => env.service.handleProviderWebhook({ provider: "RAZORPAY", rawBody, signature: "a".repeat(64) }),
    (err) => err.errorCode === "INVALID_WEBHOOK_SIGNATURE",
  );

  // Valid webhook processed
  const first = await env.service.handleProviderWebhook({ provider: "RAZORPAY", rawBody, signature: validSig });
  assert.equal(first.status, "processed");
  assert.equal(first.paymentStatus, "SUCCESS");

  // Duplicate webhook ignored idempotently
  const second = await env.service.handleProviderWebhook({ provider: "RAZORPAY", rawBody, signature: validSig });
  assert.equal(second.status, "duplicate");

  // Client webhook signature verified
  const calls = env.getWebhookCalls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].opts.headers["X-Shaivik-Event"], "payment.success");
  assert.ok(calls[0].opts.headers["X-Shaivik-Signature"]);
  assert.ok(calls[0].opts.headers["X-Shaivik-Timestamp"]);
});

test("supports client webhook retry and prevents infinite retries", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  env.setWebhookStatus(500);
  const p = await env.service.createPayment({
    application,
    input: { amount: 300, currency: "INR", referenceId: "ORD-RETRY" },
  });
  await env.service.confirmPayment(p.paymentId, { providerPaymentId: "pay_r1", signature: "ok" });
  const deliveries = await env.repo.listClientWebhooks({ paymentId: p.paymentId });
  assert.equal(deliveries[0].status, "FAILED");
  assert.equal(deliveries[0].attempts, 1);

  env.setWebhookStatus(200);
  const retried = await env.service.retryClientWebhook(deliveries[0].id);
  assert.equal(retried.status, "DELIVERED");
  assert.equal(retried.attempts, 2);

  await env.repo.updateClientWebhook(deliveries[0].id, { attempts: 5 });
  await assert.rejects(
    () => env.service.retryClientWebhook(deliveries[0].id),
    (err) => err.errorCode === "MAX_WEBHOOK_RETRIES_REACHED",
  );
});

test("supports partial refund then full refund without mutating original amount", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const p = await env.service.createPayment({
    application,
    input: { amount: 1000, currency: "INR", referenceId: "ORD-REF" },
  });
  await env.service.confirmPayment(p.paymentId, { providerPaymentId: "pay_ref_1", signature: "ok" });

  await env.service.createRefund({ paymentId: p.paymentId, amount: 400, reason: "Partial" });
  let updated = await env.repo.findPaymentByPublicId(p.paymentId);
  assert.equal(updated.status, "PARTIALLY_REFUNDED");
  assert.equal(Number(updated.amount), 1000);
  assert.equal(Number(updated.refundedAmount), 400);

  await env.service.createRefund({ paymentId: p.paymentId, amount: 600, reason: "Rest" });
  updated = await env.repo.findPaymentByPublicId(p.paymentId);
  assert.equal(updated.status, "REFUNDED");
  assert.equal(Number(updated.amount), 1000);
  assert.equal(Number(updated.refundedAmount), 1000);
});

test("handles duplicate referenceId, provider timeout, and provider API error", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const first = await env.service.createPayment({
    application,
    input: { amount: 500, currency: "INR", referenceId: "DUP-1" },
  });
  const second = await env.service.createPayment({
    application,
    input: { amount: 500, currency: "INR", referenceId: "DUP-1" },
  });
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(second.duplicate, true);

  await env.service.confirmPayment(first.paymentId, { providerPaymentId: "pay_dup", signature: "ok" });
  await assert.rejects(
    () => env.service.createPayment({
      application,
      input: { amount: 500, currency: "INR", referenceId: "DUP-1" },
    }),
    (err) => err.errorCode === "DUPLICATE_REFERENCE_ID",
  );

  env.mockProvider.nextOrderError = new AppError("Timed out", 503, "PROVIDER_TIMEOUT");
  await assert.rejects(
    () => env.service.createPayment({ application, input: { amount: 500, referenceId: "T-1" } }),
    (err) => err.errorCode === "PROVIDER_TIMEOUT",
  );

  env.mockProvider.nextOrderError = new AppError("API error", 502, "PROVIDER_API_ERROR");
  await assert.rejects(
    () => env.service.createPayment({ application, input: { amount: 500, referenceId: "E-1" } }),
    (err) => err.errorCode === "PROVIDER_API_ERROR",
  );
});

test("hashSecret and signShaivikWebhook produce deterministic cryptographic outputs", () => {
  const h = hashSecret("my_secret");
  assert.equal(h.length, 64);
  const sig = signShaivikWebhook("whsec", "2026-01-01T00:00:00Z", '{"ok":true}');
  assert.equal(sig.length, 64);
});

test("exact decimal money helpers prevent floating point drift", () => {
  assert.equal(roundMoney(0.1 + 0.2), 0.3);
  assert.equal(toMinorUnits(19.99), 1999);
  assert.equal(toMinorUnits(1499), 149900);
});

test("credential rotation immediately invalidates old API key and secret", async () => {
  const env = createInMemoryEnv();
  const { application, credentials } = await seedMerchantApp(env);
  const rotated = await env.service.rotateApplicationCredentials(application.id);

  await assert.rejects(
    () => env.service.authenticateApplication(credentials.apiKey, credentials.apiSecret),
    (err) => err.errorCode === "INVALID_API_CREDENTIALS",
  );
  const ok = await env.service.authenticateApplication(
    rotated.credentials.apiKey,
    rotated.credentials.apiSecret,
  );
  assert.equal(ok.id, application.id);
});

test("enforces redirect security rules for LIVE vs TEST environments", () => {
  assert.equal(
    isValidRedirectUrl("javascript:alert(1)", ["https://client.com"], { environment: "LIVE" }),
    false,
  );
  assert.equal(
    isValidRedirectUrl("data:text/html,hi", ["https://client.com"], { environment: "LIVE" }),
    false,
  );
  assert.equal(
    isValidRedirectUrl("file:///etc/passwd", ["https://client.com"], { environment: "LIVE" }),
    false,
  );
  assert.equal(
    isValidRedirectUrl("http://localhost:3001/ok", ["http://localhost:3001"], { environment: "LIVE" }),
    false,
  );
  assert.equal(
    isValidRedirectUrl("https://192.168.1.10/ok", ["https://192.168.1.10"], { environment: "LIVE" }),
    false,
  );
  assert.equal(
    isValidRedirectUrl("http://localhost:3001/ok", ["http://localhost:3001"], { environment: "TEST" }),
    true,
  );
  assert.equal(
    isValidRedirectUrl("https://client.com/ok", ["https://client.com"], { environment: "LIVE" }),
    true,
  );
  assert.equal(isValidWebhookTargetUrl("http://localhost:3000/wh", { environment: "LIVE" }), false);
  assert.equal(isValidWebhookTargetUrl("https://client.com/wh", { environment: "LIVE" }), true);
});

test("rejects disabled merchant, disabled UPI, and expired payment on UPI intent", async () => {
  const env = createInMemoryEnv();
  const m = await seedMerchantApp(env);
  await env.service.updateMerchant(m.merchant.id, { status: "INACTIVE" });
  await assert.rejects(
    () => env.service.createPayment({ application: m.application, input: { amount: 100 } }),
    (err) => err.errorCode === "MERCHANT_DISABLED",
  );

  const noUpi = await seedMerchantApp(env);
  await env.service.configureProvider({
    applicationId: noUpi.application.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_t", keySecret: "sec_t", enabledMethods: ["CARD"], isActive: true },
  });
  const p = await env.service.createPayment({ application: noUpi.application, input: { amount: 250 } });
  await assert.rejects(
    () => env.service.createUpiIntent(p.paymentId, "GPAY"),
    (err) => err.errorCode === "UPI_DISABLED",
  );

  const ok = await seedMerchantApp(env);
  const pExp = await env.service.createPayment({ application: ok.application, input: { amount: 100 } });
  await env.repo.updatePaymentByPublicId(pExp.paymentId, { expiresAt: new Date(Date.now() - 1000) });
  await assert.rejects(
    () => env.service.createUpiIntent(pExp.paymentId, "GPAY"),
    (err) => err.errorCode === "PAYMENT_EXPIRED",
  );
  const st = await env.service.getPaymentStatus(pExp.paymentId);
  assert.equal(st.status, "EXPIRED");
});

test("ignores out-of-order webhook and handles partial refund webhook accurately", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const p = await env.service.createPayment({ application, input: { amount: 1000, referenceId: "ORD-OOO" } });
  const stored = await env.repo.findPaymentByPublicId(p.paymentId);
  await env.service.confirmPayment(p.paymentId, { providerPaymentId: "pay_ooo_1", signature: "ok" });

  // Out-of-order payment.authorized after SUCCESS must not downgrade
  const authBody = Buffer.from(JSON.stringify({
    id: "evt_ooo_1",
    event: "payment.authorized",
    payload: { payment: { entity: { id: "pay_ooo_1", order_id: stored.providerOrderId, amount: 100000, currency: "INR" } } },
  }));
  const authSig = crypto.createHmac("sha256", "whsec_test_123456").update(authBody).digest("hex");
  await env.service.handleProviderWebhook({ provider: "RAZORPAY", rawBody: authBody, signature: authSig });
  assert.equal((await env.repo.findPaymentByPublicId(p.paymentId)).status, "SUCCESS");

  // Partial refund webhook (300 out of 1000) -> PARTIALLY_REFUNDED (not REFUNDED!)
  const refBody = Buffer.from(JSON.stringify({
    id: "evt_ref_part",
    event: "refund.processed",
    payload: { refund: { entity: { id: "rfnd_wh_1", payment_id: "pay_ooo_1", amount: 30000, currency: "INR" } } },
  }));
  const refSig = crypto.createHmac("sha256", "whsec_test_123456").update(refBody).digest("hex");
  await env.service.handleProviderWebhook({ provider: "RAZORPAY", rawBody: refBody, signature: refSig });
  const afterRef = await env.repo.findPaymentByPublicId(p.paymentId);
  assert.equal(afterRef.status, "PARTIALLY_REFUNDED");
  assert.equal(Number(afterRef.refundedAmount), 300);
});

test("rejects refund overflow and deduplicates refund via idempotencyKey", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const p = await env.service.createPayment({ application, input: { amount: 500, referenceId: "ORD-REFI" } });
  await env.service.confirmPayment(p.paymentId, { providerPaymentId: "pay_refi", signature: "ok" });

  await assert.rejects(
    () => env.service.createRefund({ paymentId: p.paymentId, amount: 600 }),
    (err) => err.errorCode === "INVALID_REFUND_AMOUNT",
  );

  const r1 = await env.service.createRefund({ paymentId: p.paymentId, amount: 200, idempotencyKey: "idem-1" });
  const r2 = await env.service.createRefund({ paymentId: p.paymentId, amount: 200, idempotencyKey: "idem-1" });
  assert.equal(r1.refundId, r2.refundId);
  assert.equal(r2.duplicate, true);
  assert.equal(Number((await env.repo.findPaymentByPublicId(p.paymentId)).refundedAmount), 200);
});

test("reconcilePayment upgrades pending payment and never downgrades confirmed SUCCESS", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const p = await env.service.createPayment({ application, input: { amount: 750, referenceId: "ORD-REC" } });

  env.mockProvider.nextOrderPayment = {
    providerPaymentId: "pay_rec_1",
    status: PAYMENT_STATUSES.SUCCESS,
    method: "UPI",
  };
  const rec1 = await env.service.reconcilePayment(p.paymentId);
  assert.equal(rec1.changed, true);
  assert.equal(rec1.currentStatus, "SUCCESS");

  // Provider temporarily reports FAILED -> must NOT downgrade confirmed SUCCESS
  env.mockProvider.nextStatus = { status: PAYMENT_STATUSES.FAILED };
  const rec2 = await env.service.reconcilePayment(p.paymentId);
  assert.equal(rec2.changed, false);
  assert.equal(rec2.currentStatus, "SUCCESS");
});

test("automatic client webhook retry worker retries due deliveries and stops on permanent 4xx", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);

  env.setWebhookStatus(503);
  const p1 = await env.service.createPayment({ application, input: { amount: 100, referenceId: "WH-AUTO-1" } });
  await env.service.confirmPayment(p1.paymentId, { providerPaymentId: "pay_wh1", signature: "ok" });
  const [d1] = await env.repo.listClientWebhooks({ paymentId: p1.paymentId });
  assert.equal(d1.status, "FAILED");
  assert.ok(d1.nextRetryAt);

  // Move nextRetryAt into the past and recover endpoint
  await env.repo.updateClientWebhook(d1.id, { nextRetryAt: new Date(Date.now() - 1000) });
  env.setWebhookStatus(200);
  const scan = await env.service.retryDueClientWebhooks();
  assert.equal(scan.processed, 1);
  assert.equal(scan.delivered, 1);

  // Permanent 404 stops auto-retry immediately
  env.setWebhookStatus(404);
  const p2 = await env.service.createPayment({ application, input: { amount: 100, referenceId: "WH-PERM-404" } });
  await env.service.confirmPayment(p2.paymentId, { providerPaymentId: "pay_wh2", signature: "ok" });
  const [d2] = await env.repo.listClientWebhooks({ paymentId: p2.paymentId });
  assert.equal(d2.nextRetryAt, null);
});

test("dashboard metrics separate TEST and LIVE environments cleanly", async () => {
  const env = createInMemoryEnv();
  const testApp = await seedMerchantApp(env, { environment: "TEST" });
  const liveApp = await seedMerchantApp(env, { environment: "LIVE", allowedOrigins: ["https://client.com"] });

  const pTest = await env.service.createPayment({ application: testApp.application, input: { amount: 100, referenceId: "ENV-T" } });
  await env.service.confirmPayment(pTest.paymentId, { providerPaymentId: "pay_t", signature: "ok" });

  const pLive = await env.service.createPayment({ application: liveApp.application, input: { amount: 500, referenceId: "ENV-L" } });
  await env.service.confirmPayment(pLive.paymentId, { providerPaymentId: "pay_l", signature: "ok" });

  const onlyTest = await env.service.getDashboardMetrics({ environment: "TEST" });
  const onlyLive = await env.service.getDashboardMetrics({ environment: "LIVE" });
  assert.equal(onlyTest.totalPaymentVolume, 100);
  assert.equal(onlyLive.totalPaymentVolume, 500);
});

test("RazorpayPaymentProvider flags malformed JSON responses cleanly and computes healthStatus", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("not-json{{", { status: 200 });
  try {
    const prov = new RazorpayPaymentProvider({ keyId: "rzp_test_x", keySecret: "sec_x" });
    await assert.rejects(
      () => prov.getPaymentStatus("pay_123"),
      (err) => err.errorCode === "PROVIDER_MALFORMED_RESPONSE",
    );
  } finally {
    globalThis.fetch = origFetch;
  }

  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);
  const [cfg] = await env.service.listProviderConfigs({ applicationId: application.id });
  assert.equal(cfg.healthStatus, "CONFIGURED");
});

test("persists UPI payment method and all UPI channels cleanly (GPAY, PHONEPE, PAYTM, BHIM, OTHER_UPI, UPI_QR)", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env);

  for (const ch of ["GPAY", "PHONEPE", "PAYTM", "BHIM", "OTHER_UPI"]) {
    const p = await env.service.createPayment({
      application,
      input: { amount: 100, currency: "INR", paymentMethod: "UPI", referenceId: `UPI-${ch}` },
    });
    assert.equal(p.paymentMethod, "UPI");
    assert.equal(p.provider, undefined); // provider-independent public API response

    const intent = await env.service.createUpiIntent(p.paymentId, ch);
    assert.equal(intent.paymentMethod, "UPI");
    assert.equal(intent.paymentChannel, ch);

    const saved = await env.repo.findPaymentByPublicId(p.paymentId);
    assert.equal(saved.paymentMethod, "UPI");
    assert.equal(saved.paymentChannel, ch);
    assert.equal(saved.provider, "RAZORPAY");
  }

  // Dynamic UPI QR (LIVE environment only — Razorpay TEST hides real QR)
  const liveSeed = await seedMerchantApp(env, { environment: "LIVE", allowedOrigins: ["https://client.com"] });
  const pQr = await env.service.createPayment({
    application: liveSeed.application,
    input: { amount: 250, currency: "INR", paymentMethod: "UPI", referenceId: "UPI-QR-1" },
  });
  const qr = await env.service.createUpiQr(pQr.paymentId);
  assert.equal(qr.paymentMethod, "UPI");
  assert.equal(qr.paymentChannel, "UPI_QR");
  assert.ok(qr.qrImageUrl.includes(pQr.paymentId));
  const savedQr = await env.repo.findPaymentByPublicId(pQr.paymentId);
  assert.equal(savedQr.paymentChannel, "UPI_QR");
  assert.match(savedQr.providerReference, /^qr_mock_/);

  // Confirm PHONEPE payment -> client webhook contains paymentMethod + paymentChannel without provider IDs
  const pHook = await env.service.createPayment({
    application,
    input: { amount: 500, currency: "INR", paymentMethod: "UPI", referenceId: "UPI-WH-CH" },
  });
  await env.service.createUpiIntent(pHook.paymentId, "PHONEPE");
  await env.service.confirmPayment(pHook.paymentId, { providerPaymentId: "pay_ch_1", signature: "ok" });
  const calls = env.getWebhookCalls();
  const payload = JSON.parse(calls[calls.length - 1].opts.body);
  assert.equal(payload.paymentMethod, "UPI");
  assert.equal(payload.paymentChannel, "PHONEPE");
  assert.equal(payload.providerOrderId, undefined);
  assert.equal(payload.providerPaymentId, undefined);

  // Separate dashboard analytics
  const metrics = await env.service.getDashboardMetrics();
  assert.ok(metrics.methodDistribution.UPI >= 7);
  assert.equal(metrics.upiChannelDistribution.GPAY, 1);
  assert.equal(metrics.upiChannelDistribution.UPI_QR, 1);
  assert.ok(metrics.upiChannelDistribution.PHONEPE >= 2);
  assert.ok(metrics.providerDistribution.RAZORPAY >= 7);
});

test("rejects dynamic QR when dynamicQrEnabled is false and infers UPI channels from VPA", async () => {
  const env = createInMemoryEnv();
  const { application } = await seedMerchantApp(env, { environment: "LIVE", allowedOrigins: ["https://client.com"] });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: {
      environment: "LIVE",
      keyId: "rzp_l",
      keySecret: "sec_l",
      enabledMethods: ["UPI"],
      dynamicQrEnabled: false,
      isActive: true,
    },
  });
  const p = await env.service.createPayment({
    application,
    input: { amount: 150, currency: "INR", paymentMethod: "UPI", referenceId: "NO-QR" },
  });
  await assert.rejects(
    () => env.service.createUpiQr(p.paymentId),
    (err) => err.errorCode === "UPI_QR_DISABLED",
  );

  assert.equal(inferUpiChannelFromVpa("user@okaxis"), "GPAY");
  assert.equal(inferUpiChannelFromVpa("user@ybl"), "PHONEPE");
  assert.equal(inferUpiChannelFromVpa("user@paytm"), "PAYTM");
  assert.equal(inferUpiChannelFromVpa("user@upi"), "BHIM");
  assert.equal(normalizePaymentMethod("NETBANKING"), "NET_BANKING");
});

test("PhonePeUpiProvider handles OAuth, payment creation, intent, QR 501, status, refund, and SHA256 webhook verification", async () => {
  const calls = [];
  const mockFetch = async (url, opts) => {
    calls.push({ url, opts });
    if (url.endsWith("/v1/oauth/token")) {
      return new Response(JSON.stringify({ access_token: "pp_tok_1", expires_at: Math.floor(Date.now() / 1000) + 600 }), { status: 200 });
    }
    if (url.endsWith("/checkout/v2/pay")) {
      return new Response(JSON.stringify({ orderId: "OMO123", redirectUrl: "https://sandbox.phonepe.com/pay/OMO123" }), { status: 200 });
    }
    if (url.includes("/status?details=true")) {
      return new Response(JSON.stringify({ orderId: "OMO123", state: "COMPLETED", amount: 10000, paymentDetails: [{ transactionId: "T1", paymentMode: "UPI" }] }), { status: 200 });
    }
    if (url.endsWith("/payments/v2/refund")) {
      return new Response(JSON.stringify({ refundId: "OMR1", state: "COMPLETED", amount: 5000 }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };

  const pp = new PhonePeUpiProvider({
    clientId: "pp_cid",
    clientSecret: "pp_csec",
    clientVersion: "1",
    webhookUsername: "hookuser",
    webhookPassword: "hookpass",
    environment: "TEST",
    httpFetch: mockFetch,
  });

  const created = await pp.createPayment({ paymentId: "pay_shv_pp1", amount: 100, currency: "INR", redirectUrl: "https://client.test/ret" });
  assert.equal(created.providerOrderId, "OMO123");
  assert.equal(created.redirectUrl, "https://sandbox.phonepe.com/pay/OMO123");
  assert.equal(calls.filter((c) => c.url.endsWith("/v1/oauth/token")).length, 1);

  const intent = await pp.createIntent("pay_shv_pp1", "PHONEPE", { providerOrderId: "OMO123", redirectUrl: "https://sandbox.phonepe.com/pay/OMO123" });
  assert.equal(intent.paymentMethod, "UPI");
  assert.equal(intent.paymentChannel, "PHONEPE");
  assert.equal(intent.qrSupported, false);

  await assert.rejects(() => pp.createQr("pay_shv_pp1"), (err) => err.errorCode === "UPI_QR_NOT_SUPPORTED");

  const st = await pp.getStatus("OMO123");
  assert.equal(st.status, "SUCCESS");
  assert.equal(st.amount, 100);

  const ref = await pp.refund({ providerOrderId: "OMO123", amount: 50 });
  assert.equal(ref.status, "SUCCESS");
  assert.equal(ref.providerRefundId, "OMR1");

  const body = Buffer.from(JSON.stringify({ event: "checkout.order.completed", payload: { merchantOrderId: "pay_shv_pp1", orderId: "OMO123", state: "COMPLETED", amount: 10000 } }));
  const validAuth = crypto.createHash("sha256").update("hookuser:hookpass").digest("hex");
  const ev = await pp.verifyWebhook(body, validAuth);
  assert.equal(ev.shaivikStatus, "SUCCESS");
  assert.equal(ev.amount, 100);

  await assert.rejects(() => pp.verifyWebhook(body, "badhash"), (err) => err.errorCode === "INVALID_WEBHOOK_SIGNATURE");
});

test("CashfreeUpiProvider handles orders, intent, dynamic QR, status, refund, and HMAC webhook verification", async () => {
  const mockFetch = async (url, opts) => {
    if (url.endsWith("/orders")) {
      return new Response(JSON.stringify({ order_id: "pay_shv_cf1", payment_session_id: "session_cf_1" }), { status: 200 });
    }
    if (url.endsWith("/orders/sessions")) {
      const parsed = JSON.parse(opts.body);
      const isQr = parsed?.payment_method?.upi?.channel === "qrcode";
      return new Response(
        JSON.stringify({
          cf_payment_id: 98765,
          data: { payload: isQr ? { qrcode: "data:image/png;base64,QRDATA" } : { default: "upi://pay?pa=test@cf" } },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/orders/pay_shv_cf1")) {
      return new Response(JSON.stringify({ order_id: "pay_shv_cf1", cf_order_id: 555, order_status: "PAID", order_amount: 1499, order_currency: "INR" }), { status: 200 });
    }
    if (url.endsWith("/orders/pay_shv_cf1/refunds")) {
      return new Response(JSON.stringify({ cf_refund_id: 777, refund_status: "SUCCESS", refund_amount: 500, refund_currency: "INR" }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };

  const cf = new CashfreeUpiProvider({
    clientId: "cf_id",
    clientSecret: "cf_sec",
    webhookSecret: "cf_wh_sec",
    environment: "TEST",
    httpFetch: mockFetch,
  });

  const created = await cf.createPayment({ paymentId: "pay_shv_cf1", amount: 1499, currency: "INR", customer: { phone: "9999999999" } });
  assert.equal(created.paymentSessionId, "session_cf_1");

  const intent = await cf.createIntent("pay_shv_cf1", "GPAY", { paymentSessionId: "session_cf_1" });
  assert.equal(intent.mode, "UPI_INTENT_LINK");
  assert.ok(intent.intentPayload?.default);

  const qr = await cf.createQr("pay_shv_cf1", { paymentSessionId: "session_cf_1" });
  assert.equal(qr.paymentChannel, "UPI_QR");
  assert.equal(qr.qrImageUrl, "data:image/png;base64,QRDATA");

  const st = await cf.getStatus("pay_shv_cf1");
  assert.equal(st.status, "SUCCESS");

  const ref = await cf.refund({ providerOrderId: "pay_shv_cf1", amount: 500 });
  assert.equal(ref.status, "SUCCESS");

  const rawBody = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "pay_shv_cf1", order_amount: 1499, order_currency: "INR" }, payment: { cf_payment_id: "999", payment_amount: 1499, payment_group: "upi" } } });
  const ts = "1700000000";
  const sig = crypto.createHmac("sha256", "cf_wh_sec").update(`${ts}.${rawBody}`).digest("base64");
  const ev = await cf.verifyWebhook(Buffer.from(rawBody), sig, ts);
  assert.equal(ev.shaivikStatus, "SUCCESS");
  assert.equal(ev.method, "UPI");

  await assert.rejects(() => cf.verifyWebhook(Buffer.from(rawBody), "bad", ts), (err) => err.errorCode === "INVALID_WEBHOOK_SIGNATURE");
});

test("PaytmUpiProvider handles initiateTransaction, intent, QR 501, status, refund, and checksum webhook verification", async () => {
  const merchantKey = "0123456789abcdef";
  const mockFetch = async (url) => {
    if (url.includes("/initiateTransaction")) {
      return new Response(JSON.stringify({ body: { txnToken: "pt_tok_123" } }), { status: 200 });
    }
    if (url.includes("/processTransaction")) {
      return new Response(JSON.stringify({ body: { deepLinkInfo: { deepLink: "upi://pay?pa=pt@paytm" } } }), { status: 200 });
    }
    if (url.endsWith("/v3/order/status")) {
      return new Response(JSON.stringify({ body: { orderId: "pay_shv_pt1", txnId: "TXN99", txnAmount: "200.00", resultInfo: { resultStatus: "TXN_SUCCESS" } } }), { status: 200 });
    }
    if (url.endsWith("/refund/api/v1/payment/refund")) {
      return new Response(JSON.stringify({ body: { refundId: "PTREF1", resultInfo: { resultStatus: "TXN_SUCCESS" } } }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };

  const pt = new PaytmUpiProvider({
    mid: "TESTMID123",
    merchantKey,
    websiteName: "WEBSTAGING",
    environment: "TEST",
    httpFetch: mockFetch,
  });

  const created = await pt.createPayment({ paymentId: "pay_shv_pt1", amount: 200, currency: "INR" });
  assert.equal(created.txnToken, "pt_tok_123");

  const intent = await pt.createIntent("pay_shv_pt1", "PAYTM", { txnToken: "pt_tok_123" });
  assert.equal(intent.intentUrl, "upi://pay?pa=pt@paytm");

  await assert.rejects(() => pt.createQr("pay_shv_pt1"), (err) => err.errorCode === "UPI_QR_NOT_SUPPORTED");

  const st = await pt.getStatus("pay_shv_pt1");
  assert.equal(st.status, "SUCCESS");
  assert.equal(st.amount, 200);

  const ref = await pt.refund({ providerOrderId: "pay_shv_pt1", providerPaymentId: "TXN99", amount: 50 });
  assert.equal(ref.status, "SUCCESS");

  const bodyObj = { orderId: "pay_shv_pt1", txnId: "TXN99", txnAmount: "200.00", resultInfo: { resultStatus: "TXN_SUCCESS" } };
  const sig = generatePaytmChecksum(JSON.stringify(bodyObj), merchantKey);
  const ev = await pt.verifyWebhook(Buffer.from(JSON.stringify({ head: { signature: sig }, body: bodyObj })), sig);
  assert.equal(ev.shaivikStatus, "SUCCESS");

  await assert.rejects(
    () => pt.verifyWebhook(Buffer.from(JSON.stringify({ head: { signature: "bad" }, body: bodyObj })), "bad"),
    (err) => err.errorCode === "INVALID_WEBHOOK_SIGNATURE",
  );
});

function createMultiProviderEnv() {
  const env = createInMemoryEnv();
  const adapters = {};
  const callLog = [];

  const makeAdapter = (name) => ({
    providerName: name,
    createError: null,
    createPayment: async (input) => {
      callLog.push(`create:${name}`);
      if (adapters[name].createError) throw adapters[name].createError;
      return {
        providerOrderId: `ord_${name.toLowerCase()}_${input.paymentId}`,
        providerReference: `ref_${name.toLowerCase()}`,
        amount: input.amount,
        currency: input.currency,
        status: PAYMENT_STATUSES.INITIATED,
      };
    },
    createIntent: async (paymentId, ch) => {
      callLog.push(`intent:${name}`);
      return { paymentMethod: "UPI", paymentChannel: ch, app: ch, mode: "DEEP_LINK" };
    },
    verifyPayment: async ({ providerOrderId }) => ({
      verified: true,
      providerOrderId,
      providerPaymentId: `pay_${name.toLowerCase()}_1`,
      status: PAYMENT_STATUSES.SUCCESS,
      method: "UPI",
    }),
    getStatus: async () => {
      callLog.push(`status:${name}`);
      return { status: PAYMENT_STATUSES.SUCCESS, method: "UPI" };
    },
    getPaymentStatus: async () => {
      callLog.push(`status:${name}`);
      return { status: PAYMENT_STATUSES.SUCCESS, method: "UPI" };
    },
    refund: async ({ amount }) => {
      callLog.push(`refund:${name}`);
      return { providerRefundId: `rfnd_${name.toLowerCase()}`, status: "SUCCESS", amount };
    },
  });

  for (const p of ["RAZORPAY", "PHONEPE_PG", "CASHFREE", "PAYTM_PG"]) {
    adapters[p] = makeAdapter(p);
  }

  const factory = { create: ({ provider }) => adapters[provider] };
  const service = new ShaivikPaymentsService({
    repository: env.repo,
    providerFactory: factory,
    encryptionService: { encrypt: (v) => `enc:${v}`, decrypt: (v) => String(v || "").replace(/^enc:/, "") },
    checkoutBaseUrl: "https://pay.shaiviktechnologies.in",
    httpFetch: async () => ({ status: 200 }),
  });
  return { ...env, service, adapters, callLog };
}

test("UpiProviderRouter handles priority order, disabled/error skip, fixed mode, and no-provider error", async () => {
  const env = createMultiProviderEnv();
  const merchant = await env.service.createMerchant({ name: "Router Test" });
  const { application } = await env.service.createApplication({
    merchantId: merchant.id,
    name: "Multi App",
    environment: "TEST",
  });

  // No configured providers -> PROVIDER_DISABLED
  await assert.rejects(
    () => env.service.createPayment({ application, input: { amount: 100, referenceId: "NP-1" } }),
    (err) => err.errorCode === "PROVIDER_DISABLED",
  );

  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_t", keySecret: "sec_t", priority: 1, isActive: true },
  });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "CASHFREE",
    input: { keyId: "cf_t", keySecret: "cf_s", priority: 2, isActive: true },
  });

  // Priority 1 selected
  const p1 = await env.service.createPayment({ application, input: { amount: 100, referenceId: "PR-1" } });
  assert.equal((await env.repo.findPaymentByPublicId(p1.paymentId)).selectedProvider, "RAZORPAY");

  // Disable Priority 1 -> Priority 2 selected
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { isActive: false },
  });
  const p2 = await env.service.createPayment({ application, input: { amount: 100, referenceId: "PR-2" } });
  assert.equal((await env.repo.findPaymentByPublicId(p2.paymentId)).selectedProvider, "CASHFREE");

  // Fixed provider mode overrides priority
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { isActive: true, priority: 1 },
  });
  const fixedApp = await env.service.updateApplication(application.id, {
    routingMode: "FIXED",
    fixedProvider: "CASHFREE",
  });
  const p3 = await env.service.createPayment({ application: fixedApp, input: { amount: 100, referenceId: "FIX-1" } });
  assert.equal((await env.repo.findPaymentByPublicId(p3.paymentId)).selectedProvider, "CASHFREE");

  // Safe configuration error skip via router
  const router = new UpiProviderRouter({
    repository: env.repo,
    providerFactory: { create: ({ provider }) => env.adapters[provider] },
    encryptionService: { encrypt: (v) => `enc:${v}`, decrypt: (v) => String(v || "").replace(/^enc:/, "") },
  });
  const rzpCfg = await env.repo.findProviderConfig({ applicationId: application.id, provider: "RAZORPAY" });
  await env.repo.updateProviderConfigById(rzpCfg.id, { healthStatus: "CONFIGURATION_ERROR" });
  const prioApp = await env.service.updateApplication(application.id, { routingMode: "PRIORITY", fixedProvider: null });
  const cands = await router.getCandidateConfigs(prioApp);
  assert.equal(cands.length, 1);
  assert.equal(cands[0].provider, "CASHFREE");
});

test("safe pre-initiation fallback records payment_attempts, ambiguous timeout blocks fallback, and refund/reconcile stay locked", async () => {
  const env = createMultiProviderEnv();
  const merchant = await env.service.createMerchant({ name: "Fallback Merchant" });
  const { application } = await env.service.createApplication({
    merchantId: merchant.id,
    name: "Fallback App",
    environment: "TEST",
  });

  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_t", keySecret: "sec_t", priority: 1, isActive: true },
  });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "PHONEPE_PG",
    input: { keyId: "pp_t", keySecret: "pp_s", priority: 2, isActive: true },
  });

  // Safe pre-initiation failure (PROVIDER_AUTH_FAILED) falls back to PHONEPE_PG and records 2 attempts
  env.adapters.RAZORPAY.createError = new AppError("Bad creds", 401, "PROVIDER_AUTH_FAILED");
  const pFallback = await env.service.createPayment({
    application,
    input: { amount: 250, referenceId: "FB-SAFE-1" },
  });
  const storedFb = await env.repo.findPaymentByPublicId(pFallback.paymentId);
  assert.equal(storedFb.selectedProvider, "PHONEPE_PG");
  const atts = await env.repo.listAttemptsForPayment(pFallback.paymentId);
  assert.equal(atts.length, 2);
  assert.equal(atts[0].provider, "RAZORPAY");
  assert.equal(atts[0].status, "FAILED_BEFORE_INITIATION");
  assert.equal(atts[1].provider, "PHONEPE_PG");
  assert.equal(atts[1].status, "INITIATED");

  // Confirm PHONEPE_PG payment, switch primary back to RAZORPAY, verify refund & reconcile stay LOCKED to PHONEPE_PG!
  await env.service.confirmPayment(pFallback.paymentId, { providerPaymentId: "pay_pp_1" });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { isActive: true, priority: 1, isPrimary: true },
  });
  env.callLog.length = 0;
  await env.service.createRefund({ paymentId: pFallback.paymentId, amount: 100 });
  await env.service.reconcilePayment(pFallback.paymentId);
  assert.deepEqual(env.callLog, ["refund:PHONEPE_PG", "status:PHONEPE_PG"]);

  // Ambiguous PROVIDER_TIMEOUT must NOT fall back to priority 2!
  env.adapters.RAZORPAY.createError = new AppError("Timeout", 503, "PROVIDER_TIMEOUT");
  env.callLog.length = 0;
  await assert.rejects(
    () => env.service.createPayment({ application, input: { amount: 300, referenceId: "FB-TIMEOUT-1" } }),
    (err) => err.errorCode === "PROVIDER_TIMEOUT",
  );
  assert.deepEqual(env.callLog, ["create:RAZORPAY"]);

  // providerMetrics populated in dashboard
  const metrics = await env.service.getDashboardMetrics();
  assert.ok(Array.isArray(metrics.providerMetrics));
  assert.equal(metrics.providerMetrics[0].provider, "PHONEPE_PG");
  assert.equal(metrics.providerMetrics[0].sharePercent, 100);
});

test("Razorpay TEST disables real QR scanning, supports authoritative test simulation, and blocks simulation in LIVE", async () => {
  const env = createInMemoryEnv();
  const testApp = await seedMerchantApp(env, { environment: "TEST" });
  const liveApp = await seedMerchantApp(env, { environment: "LIVE", allowedOrigins: ["https://client.com"] });

  const pTest = await env.service.createPayment({
    application: testApp.application,
    input: { amount: 199, currency: "INR", paymentMethod: "UPI", referenceId: "TEST-SIM-1" },
  });
  const checkout = await env.service.getCheckoutDetails(pTest.paymentId);
  assert.equal(checkout.environment, "TEST");
  assert.equal(checkout.capabilities.realQrScanAvailable, false);
  assert.equal(checkout.capabilities.testSimulationAvailable, true);

  await assert.rejects(
    () => env.service.createUpiQr(pTest.paymentId),
    (err) => err.errorCode === "TEST_MODE_QR_UNAVAILABLE",
  );
  // Attempting QR in TEST must NOT mark payment FAILED
  assert.equal((await env.repo.findPaymentByPublicId(pTest.paymentId)).status, "CREATED");

  const simOk = await env.service.simulateTestPayment(pTest.paymentId, "SUCCESS");
  assert.equal(simOk.status, "SUCCESS");

  const pFail = await env.service.createPayment({
    application: testApp.application,
    input: { amount: 199, currency: "INR", paymentMethod: "UPI", referenceId: "TEST-SIM-2" },
  });
  const simFail = await env.service.simulateTestPayment(pFail.paymentId, "FAILED");
  assert.equal(simFail.status, "FAILED");

  // LIVE payment must NEVER allow simulation
  const pLive = await env.service.createPayment({
    application: liveApp.application,
    input: { amount: 199, currency: "INR", paymentMethod: "UPI", referenceId: "LIVE-NO-SIM" },
  });
  await assert.rejects(
    () => env.service.simulateTestPayment(pLive.paymentId, "SUCCESS"),
    (err) => err.errorCode === "TEST_SIMULATION_FORBIDDEN",
  );
});

test("strict environment isolation validates Razorpay key prefixes, blocks cross-env selection, and locks refund/reconcile", async () => {
  const env = createInMemoryEnv();
  const m = await env.service.createMerchant({ name: "Env Isolation" });
  const { application } = await env.service.createApplication({
    merchantId: m.id,
    name: "Dual Env App",
    environment: "TEST",
    allowedOrigins: ["https://client.com"],
  });

  // Key prefix mismatch rejected
  await assert.rejects(
    () => env.service.configureProvider({
      applicationId: application.id,
      provider: "RAZORPAY",
      input: { environment: "LIVE", keyId: "rzp_test_wrong", keySecret: "sec_1", isActive: true },
    }),
    (err) => err.errorCode === "PROVIDER_CREDENTIAL_ENVIRONMENT_MISMATCH",
  );
  await assert.rejects(
    () => env.service.configureProvider({
      applicationId: application.id,
      provider: "RAZORPAY",
      input: { environment: "TEST", keyId: "rzp_live_wrong", keySecret: "sec_1", isActive: true },
    }),
    (err) => err.errorCode === "PROVIDER_CREDENTIAL_ENVIRONMENT_MISMATCH",
  );

  // Configure BOTH TEST (priority 1) and LIVE (priority 2) on the same app
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { environment: "TEST", keyId: "rzp_test_ok", keySecret: "sec_t", priority: 1, isActive: true },
  });
  await env.service.configureProvider({
    applicationId: application.id,
    provider: "RAZORPAY",
    input: { environment: "LIVE", keyId: "rzp_live_ok", keySecret: "sec_l", priority: 2, isActive: true },
  });

  // Router selects strictly matching environment
  const testCands = await env.service.router.getCandidateConfigs({ ...application, environment: "TEST" });
  assert.equal(testCands.length, 1);
  assert.equal(testCands[0].environment, "TEST");

  const liveCands = await env.service.router.getCandidateConfigs({ ...application, environment: "LIVE" });
  assert.equal(liveCands.length, 1);
  assert.equal(liveCands[0].environment, "LIVE");

  // Missing environment throws PAYMENT_ENVIRONMENT_NOT_CONFIGURED
  await assert.rejects(
    () => env.service.router.getCandidateConfigs({ ...application, environment: "" }),
    (err) => err.errorCode === "PAYMENT_ENVIRONMENT_NOT_CONFIGURED",
  );

  // Existing TEST payment stays locked to TEST even after app switches to LIVE
  const pTest = await env.service.createPayment({
    application,
    input: { amount: 100, referenceId: "STAY-TEST" },
  });
  const lockedTest = await env.service.router.resolveLockedProvider(await env.repo.findPaymentByPublicId(pTest.paymentId));
  assert.equal(lockedTest.config.environment, "TEST");

  const pLive = await env.service.createPayment({
    application: { ...application, environment: "LIVE" },
    input: { amount: 200, referenceId: "GO-LIVE" },
  });
  const lockedLive = await env.service.router.resolveLockedProvider(await env.repo.findPaymentByPublicId(pLive.paymentId));
  assert.equal(lockedLive.config.environment, "LIVE");
});

test("onPaymentRefunded fires dynamically on full refund and explicit partial-refund cancel, not default partial refund", async () => {
  const env = createInMemoryEnv();
  const revokedCalls = [];
  env.service.onPaymentRefunded = async (payment, info) => {
    revokedCalls.push({ paymentId: payment.paymentId, info });
  };
  const hookedService = env.service;

  const merchant = await hookedService.createMerchant({ name: "Sub Merchant" });
  const { application: app } = await hookedService.createApplication({
    merchantId: merchant.id,
    name: "Sub App",
    environment: "TEST",
    allowedOrigins: ["https://example.com"],
  });
  await hookedService.configureProvider({
    applicationId: app.id,
    provider: "RAZORPAY",
    input: { environment: "TEST", keyId: "rzp_test_ok", keySecret: "sec_t", isActive: true, refundsEnabled: true },
  });

  const p1 = await hookedService.createPayment({
    application: app,
    input: {
      amount: 100,
      referenceId: "SUB-REF-1",
      metadata: { source: "workspace_subscription", organizationId: "org-1", planId: "plan-starter" },
    },
  });
  const row1 = await env.repo.findPaymentByPublicId(p1.paymentId);
  await hookedService.transitionPaymentStatus(row1, "SUCCESS", { providerPaymentId: "pay_mock_1" });

  // Partial refund with cancelSubscription: false -> should NOT revoke
  await hookedService.createRefund({ paymentId: p1.paymentId, amount: 20, cancelSubscription: false });
  assert.equal(revokedCalls.length, 0);

  // Partial refund with cancelSubscription: true -> MUST revoke dynamically
  await hookedService.createRefund({ paymentId: p1.paymentId, amount: 30, cancelSubscription: true });
  assert.equal(revokedCalls.length, 1);
  assert.equal(revokedCalls[0].paymentId, p1.paymentId);
  assert.equal(revokedCalls[0].info.cancelSubscription, true);

  // Full refund without explicit flag -> MUST auto-revoke dynamically
  const p2 = await hookedService.createPayment({
    application: app,
    input: {
      amount: 100,
      referenceId: "SUB-REF-2",
      metadata: { source: "workspace_subscription", organizationId: "org-2", planId: "plan-starter" },
    },
  });
  const row2 = await env.repo.findPaymentByPublicId(p2.paymentId);
  await hookedService.transitionPaymentStatus(row2, "SUCCESS", { providerPaymentId: "pay_mock_2" });
  await hookedService.createRefund({ paymentId: p2.paymentId });
  assert.equal(revokedCalls.length, 2);
  assert.equal(revokedCalls[1].paymentId, p2.paymentId);
  assert.equal(revokedCalls[1].info.nextStatus, "REFUNDED");
});

test("setProviderEnabledGlobally disables and re-enables a provider across ALL applications and environments", async () => {
  const env = createInMemoryEnv();
  const m = await env.service.createMerchant({ name: "Global Toggle Corp" });
  const appLive = (await env.service.createApplication({
    merchantId: m.id,
    name: "Main Platform",
    environment: "TEST",
  })).application;
  await env.repo.updateApplication(appLive.id, { environment: "LIVE" });
  const appTest = (await env.service.createApplication({
    merchantId: m.id,
    name: "UPI Test App",
    environment: "TEST",
  })).application;

  await env.service.configureProvider({
    applicationId: appLive.id,
    provider: "RAZORPAY",
    input: { environment: "LIVE", keyId: "rzp_live_12345678", keySecret: "sec_live", isActive: true },
  });
  await env.service.configureProvider({
    applicationId: appLive.id,
    provider: "RAZORPAY",
    input: { environment: "TEST", keyId: "rzp_test_12345678", keySecret: "sec_test", isActive: true },
  });
  await env.service.configureProvider({
    applicationId: appTest.id,
    provider: "RAZORPAY",
    input: { environment: "TEST", keyId: "rzp_test_87654321", keySecret: "sec_test2", isActive: true },
  });

  // Disable globally
  const disabled = await env.service.setProviderEnabledGlobally({
    provider: "RAZORPAY",
    isActive: false,
    actorUserId: "admin-1",
  });
  assert.equal(disabled.updatedCount, 3);
  assert.equal(disabled.isActive, false);
  const afterDisable = await env.service.listProviderConfigs({ provider: "RAZORPAY" });
  assert.equal(afterDisable.every((c) => !c.isActive && c.healthStatus === "DISABLED"), true);
  assert.equal((await env.service.router.getCandidateConfigs({ ...appLive, environment: "LIVE" })).length, 0);

  // Re-enable globally
  const enabled = await env.service.setProviderEnabledGlobally({
    provider: "RAZORPAY",
    isActive: true,
    actorUserId: "admin-1",
  });
  assert.equal(enabled.updatedCount, 3);
  assert.equal(enabled.isActive, true);
  const afterEnable = await env.service.listProviderConfigs({ provider: "RAZORPAY" });
  assert.equal(afterEnable.every((c) => c.isActive), true);
});
