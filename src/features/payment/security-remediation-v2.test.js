import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { AdminLoginUseCase } from "../admin/admin-auth/application/use-cases/admin-login.usecase.js";
import { AdminTwoFactorService } from "../admin/admin-auth/application/services/admin-two-factor.service.js";
import { generateBase32Secret, generateTotpCode } from "../admin/admin-auth/domain/services/totp.service.js";
import { JwtService } from "../../common/security/jwt.service.js";
import { createCsrfOriginMiddleware } from "../../common/middleware/csrf-origin.middleware.js";
import { ShaivikPaymentsService } from "./application/services/shaivik-payments.service.js";
import { PAYMENT_STATUSES } from "./domain/constants/payment-statuses.js";
import { resolveSafeHttpTarget } from "../../common/utils/safe-http-request.util.js";
import { redisClient } from "../../infrastructure/redis/redis.client.js";
import envConfig from "../../config/env.config.js";

test.after(async () => {
  if (redisClient?.isOpen) {
    await redisClient.quit().catch(() => {});
  }
});

function createTwoFactorLoginHarness({ twoFactorEnabled = true, isActive = true } = {}) {
  const secret = generateBase32Secret(20);
  const sessions = [];
  const admin = {
    id: "admin-1",
    name: "Platform Admin",
    email: "admin@shaivik.test",
    passwordHash: "hashed",
    platformRole: "PLATFORM_ADMIN",
    isActive,
    isPlatformAdmin: () => true,
    isSuperAdmin: () => true,
  };
  let twoFactorState = { enabled: twoFactorEnabled, secret_encrypted: `enc:${secret}`, recovery_codes_hash: [] };
  const encryption = {
    encrypt: (v) => `enc:${v}`,
    decrypt: (v) => String(v || "").replace(/^enc:/, ""),
  };
  const twoFactorService = new AdminTwoFactorService({
    dataSource: {
      query: async (sql) => {
        if (String(sql).includes("SELECT user_id")) {
          return [{ user_id: admin.id, ...twoFactorState }];
        }
        return [];
      },
    },
    encryptionService: encryption,
  });
  const jwtService = new JwtService();
  const useCase = new AdminLoginUseCase({
    adminAuthRepository: {
      findByEmail: async () => admin,
      findById: async () => admin,
    },
    passwordService: { compare: async () => true },
    jwtService,
    tokenHashService: { hash: (v) => `h:${v.slice(-8)}` },
    getUserPermissionsUseCase: { execute: async () => [] },
    organizationMemberRepository: { findAllByUser: async () => [] },
    organizationRepository: { findAll: async () => [], findByIds: async () => [] },
    adminSessionRepository: {
      create: async (s) => { sessions.push(s); return s; },
    },
    workspaceMemberPermissionRepository: { getPermissions: async () => [] },
    rbacRepository: { getRoleByName: async () => null, getPermissionsByRoleId: async () => [] },
    permissionRepository: { findAll: async () => [] },
    adminTwoFactorService: twoFactorService,
  });
  return { useCase, jwtService, twoFactorService, admin, secret, sessions, setTwoFactorEnabled: (v) => { twoFactorState.enabled = v; } };
}

test("SEC-002b (1): 2FA-disabled admin receives normal full tokens", async () => {
  const h = createTwoFactorLoginHarness({ twoFactorEnabled: false });
  const res = await h.useCase.execute({ email: "admin@shaivik.test", password: "pw", validate() {} });
  assert.equal(Boolean(res.data.requiresTwoFactor), false);
  assert.ok(res.data.accessToken);
  assert.ok(res.data.refreshToken);
  assert.equal(h.sessions.length, 1);
});

test("SEC-002b (2-3,9-10): 2FA-enabled admin gets challenge only; challenge rejected by access & refresh verifiers", async () => {
  const h = createTwoFactorLoginHarness({ twoFactorEnabled: true });
  const res = await h.useCase.execute({ email: "admin@shaivik.test", password: "pw", validate() {} });
  assert.equal(res.data.requiresTwoFactor, true);
  assert.ok(res.data.challengeToken);
  assert.equal(res.data.accessToken, undefined);
  assert.equal(res.data.refreshToken, undefined);
  assert.equal(h.sessions.length, 0);

  // Protected API / refresh endpoint must reject challenge token
  assert.throws(() => h.jwtService.verifyAccessToken(res.data.challengeToken), /INVALID_ACCESS_TOKEN_TYPE/);
  assert.throws(() => h.jwtService.verifyRefreshToken(res.data.challengeToken), /INVALID_REFRESH_TOKEN_TYPE/);

  // Existing access vs refresh isolation remains enforced
  const acc = h.jwtService.generateAccessToken({ userId: "admin-1" });
  const ref = h.jwtService.generateRefreshToken({ userId: "admin-1" });
  assert.throws(() => h.jwtService.verifyAccessToken(ref), /REFRESH_TOKEN_NOT_ALLOWED/);
  assert.throws(() => h.jwtService.verifyRefreshToken(acc), /ACCESS_TOKEN_NOT_ALLOWED/);
});

test("SEC-002b (4-5,7): correct TOTP succeeds, incorrect TOTP rejected, challenge replay rejected", async () => {
  const h = createTwoFactorLoginHarness({ twoFactorEnabled: true });
  const step1 = await h.useCase.execute({ email: "admin@shaivik.test", password: "pw", validate() {} });
  const challengeToken = step1.data.challengeToken;

  await assert.rejects(
    () => h.useCase.completeTwoFactorLogin({ challengeToken, code: "000000" }),
    (err) => err.errorCode === "INVALID_TWO_FACTOR_CODE" && err.statusCode === 401,
  );

  const validCode = generateTotpCode(h.secret);
  const step2 = await h.useCase.completeTwoFactorLogin({ challengeToken, code: validCode });
  assert.ok(step2.data.accessToken);
  assert.ok(step2.data.refreshToken);
  assert.equal(h.sessions.length, 1);

  // Replay MUST be rejected
  await assert.rejects(
    () => h.useCase.completeTwoFactorLogin({ challengeToken, code: validCode }),
    (err) => err.errorCode === "TWO_FACTOR_CHALLENGE_USED" && err.statusCode === 401,
  );
});

test("SEC-002b (6,8): expired challenge rejected and disabled admin rejected after challenge issuance", async () => {
  const h = createTwoFactorLoginHarness({ twoFactorEnabled: true });
  const expired = jwt.sign(
    { userId: "admin-1", tokenType: "2fa_challenge", purpose: "admin_2fa_login", jti: "exp-1" },
    envConfig.jwt.secret,
    { algorithm: "HS256", expiresIn: -10 },
  );
  await assert.rejects(
    () => h.useCase.completeTwoFactorLogin({ challengeToken: expired, code: "123456" }),
    (err) => err.errorCode === "INVALID_TWO_FACTOR_CHALLENGE",
  );

  const step1 = await h.useCase.execute({ email: "admin@shaivik.test", password: "pw", validate() {} });
  h.admin.isActive = false;
  await assert.rejects(
    () => h.useCase.completeTwoFactorLogin({ challengeToken: step1.data.challengeToken, code: generateTotpCode(h.secret) }),
    (err) => err.errorCode === "ACCOUNT_DISABLED" && err.statusCode === 403,
  );
});

test("SEC-017: CSRF Origin middleware blocks untrusted/missing Origin on cookie mutations and exempts webhooks/API keys/GET", () => {
  const mw = createCsrfOriginMiddleware({
    allowedOrigins: ["https://admin.shaiviktechnologies.in"],
    requireOriginOnCookies: true,
  });
  const invoke = (req) => {
    let status = 200;
    let body = null;
    let nextCalled = false;
    mw(
      { method: "POST", originalUrl: "/api/v1/admin/auth/logout", headers: {}, ...req },
      { status: (c) => { status = c; return { json: (b) => { body = b; } }; } },
      () => { nextCalled = true; },
    );
    return { status, body, nextCalled };
  };

  assert.equal(invoke({ headers: { cookie: "shaivik_access_token=abc", origin: "https://admin.shaiviktechnologies.in" } }).nextCalled, true);
  const evil = invoke({ headers: { cookie: "shaivik_access_token=abc", origin: "https://evil.example.com" } });
  assert.equal(evil.status, 403);
  assert.equal(evil.body.error.code, "CSRF_ORIGIN_DENIED");
  const missing = invoke({ headers: { cookie: "shaivik_access_token=abc" } });
  assert.equal(missing.status, 403);
  assert.equal(missing.body.error.code, "CSRF_ORIGIN_REQUIRED");
  assert.equal(invoke({ method: "GET", headers: { cookie: "shaivik_access_token=abc", origin: "https://evil.example.com" } }).nextCalled, true);
  assert.equal(invoke({ originalUrl: "/api/v1/payment-webhooks/razorpay", headers: {} }).nextCalled, true);
  assert.equal(invoke({ headers: { "x-shaivik-key": "shv_test_1", "x-shaivik-secret": "sec_1" } }).nextCalled, true);
});

test("Refund concurrency: two simultaneous ₹60 refunds on a ₹100 payment allow only ONE refund", async () => {
  const refunds = [];
  let seq = 1;
  const payment = {
    id: "p-uuid-1",
    paymentId: "pay_shv_race1",
    merchantId: "m1",
    applicationId: "a1",
    provider: "RAZORPAY",
    environment: "LIVE",
    amount: 100,
    currency: "INR",
    refundedAmount: 0,
    status: PAYMENT_STATUSES.SUCCESS,
    providerOrderId: "order_1",
    providerPaymentId: "pay_1",
  };
  let providerRefundCalls = 0;
  const repo = {
    findPaymentByPublicId: async () => payment,
    updatePaymentByPublicId: async (_id, d) => { Object.assign(payment, d); return payment; },
    createRefund: async (d) => { const r = { id: `ref-${seq++}`, ...d }; refunds.push(r); return r; },
    updateRefund: async (id, d) => {
      const idx = refunds.findIndex((r) => r.id === id);
      if (idx >= 0) refunds[idx] = { ...refunds[idx], ...d };
      return refunds[idx];
    },
    listRefunds: async () => refunds,
    findRefundByIdempotencyKey: async () => null,
    createTransaction: async (d) => d,
    findApplicationById: async () => ({ id: "a1", merchantId: "m1", environment: "LIVE", isActive: true }),
    findProviderConfig: async () => ({
      id: "c1", applicationId: "a1", provider: "RAZORPAY", environment: "LIVE",
      isActive: true, refundsEnabled: true, keyIdEncrypted: "enc:rzp_live_123456", keySecretEncrypted: "enc:sec_123456",
    }),
    listProviderConfigs: async () => [{
      id: "c1", applicationId: "a1", provider: "RAZORPAY", environment: "LIVE",
      isActive: true, refundsEnabled: true, keyIdEncrypted: "enc:rzp_live_123456", keySecretEncrypted: "enc:sec_123456",
    }],
  };
  const service = new ShaivikPaymentsService({
    repository: repo,
    providerFactory: {
      create: () => ({
        providerName: "RAZORPAY",
        refund: async ({ amount }) => {
          providerRefundCalls += 1;
          await new Promise((r) => setTimeout(r, 25));
          return { providerRefundId: `rfnd_${providerRefundCalls}`, status: "SUCCESS", amount };
        },
      }),
    },
    encryptionService: { encrypt: (v) => `enc:${v}`, decrypt: (v) => String(v || "").replace(/^enc:/, "") },
  });

  const results = await Promise.allSettled([
    service.createRefund({ paymentId: "pay_shv_race1", amount: 60 }),
    service.createRefund({ paymentId: "pay_shv_race1", amount: 60 }),
  ]);
  const succeeded = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(succeeded.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.errorCode, "INVALID_REFUND_AMOUNT");
  const totalRefunded = refunds.filter((r) => r.status !== "FAILED").reduce((s, r) => s + Number(r.amount), 0);
  assert.equal(totalRefunded, 60);
  assert.ok(totalRefunded <= payment.amount);
});

test("SEC-018: simulateTestPayment blocked in production and blocked on LIVE payments", async () => {
  const prevEnv = process.env.NODE_ENV;
  const service = new ShaivikPaymentsService({
    repository: {
      findPaymentByPublicId: async () => ({
        paymentId: "pay_live_1", provider: "RAZORPAY", environment: "LIVE", applicationId: "app-live", status: "CREATED",
      }),
      findApplicationById: async () => ({ id: "app-live", environment: "LIVE" }),
    },
    providerFactory: { create: () => ({}) },
    encryptionService: { encrypt: (v) => v, decrypt: (v) => v },
  });

  process.env.NODE_ENV = "production";
  delete process.env.PAYMENT_ALLOW_TEST_SIMULATION;
  try {
    await assert.rejects(
      () => service.simulateTestPayment("pay_live_1", "SUCCESS"),
      (err) => err.errorCode === "TEST_SIMULATION_FORBIDDEN" && err.statusCode === 403,
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
  }

  await assert.rejects(
    () => service.simulateTestPayment("pay_live_1", "SUCCESS"),
    (err) => err.errorCode === "TEST_SIMULATION_FORBIDDEN" && err.statusCode === 403,
  );
});

test("Production Readiness Gate derives automated security checks instead of hardcoding true", async () => {
  const app = {
    id: "app-1", merchantId: "m-1", name: "App", environment: "TEST",
    allowedOrigins: ["https://client.example.com"],
    clientWebhookUrl: "https://client.example.com/hook",
    webhookSecretEncrypted: "enc:wh",
    apiKey: "shv_test_1", apiSecretHash: "hash",
    routingMode: "PRIORITY",
  };
  const service = new ShaivikPaymentsService({
    repository: {
      findApplicationById: async () => app,
      listProviderConfigs: async () => [{
        id: "c1", applicationId: "app-1", provider: "RAZORPAY", environment: "TEST",
        isActive: true, keyIdEncrypted: "enc:rzp_test_1", keySecretEncrypted: "enc:sec_1",
        webhookConnected: true, certificationStatus: "SANDBOX_VALIDATED",
      }],
    },
    providerFactory: { create: () => ({}) },
    encryptionService: { encrypt: (v) => `enc:${v}`, decrypt: (v) => String(v).replace(/^enc:/, "") },
  });

  const before = await service.getProductionReadiness("app-1");
  assert.equal(before.status, "BLOCKED");
  assert.equal(before.checks.find((c) => c.key === "csrf_protection").passed, false);
  assert.equal(before.checks.find((c) => c.key === "security_headers").passed, false);
  assert.equal(before.checks.find((c) => c.key === "rate_limiting").passed, false);
  assert.equal(before.checks.find((c) => c.key === "provider_certified").verificationType, "OPERATOR_ATTESTED");
});

test("DNS-rebinding SSRF helper blocks loopback, private, and cloud metadata addresses", async () => {
  for (const url of [
    "http://127.0.0.1/hook",
    "http://10.0.0.1/hook",
    "http://172.16.0.1/hook",
    "http://192.168.1.1/hook",
    "http://169.254.169.254/latest/meta-data/",
    "http://metadata.google.internal/",
    "http://[::1]/hook",
    "http://localhost/hook",
  ]) {
    await assert.rejects(() => resolveSafeHttpTarget(url));
  }
});
