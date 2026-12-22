import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";
import { ShaivikPaymentsService } from "./application/services/shaivik-payments.service.js";
import { isValidWebhookTargetUrl } from "./domain/services/payment-security.utils.js";
import { PAYMENT_STATUSES } from "./domain/constants/payment-statuses.js";
import { AdminTwoFactorService } from "../admin/admin-auth/application/services/admin-two-factor.service.js";
import { RefreshTokenUseCase } from "../admin/admin-auth/application/use-cases/refresh-token.usecase.js";
import { BootstrapAdminUseCase } from "../admin/admin-auth/application/use-cases/bootstrap-admin.usecase.js";
import { JwtService } from "../../common/security/jwt.service.js";
import { sanitizeRequestBodyMiddleware } from "../../common/middleware/sanitize-input.middleware.js";
import { createSerializedImageName } from "../upload/application/use-cases/upload-file.use-case.js";
import { LocalStorageProvider } from "../upload/infrastructure/storage/local-storage.provider.js";
import { WorkspaceSettingsController } from "../workspace/settings/presentation/controllers/workspace-settings.controller.js";
import { PaymentController } from "./presentation/controllers/payment.controller.js";
import { OrganizationDataExportService } from "../organization/application/organization-data-export.service.js";
import { InvoiceService } from "../invoice/application/services/invoice.service.js";
import { generatePaymentReceiptPdf } from "./infrastructure/services/payment-receipt-pdf.generator.js";

function createWebhookTenantEnv() {
  const merchants = new Map();
  const applications = new Map();
  const providerConfigs = new Map();
  const payments = new Map();
  const transactions = [];
  const webhookEvents = new Map();
  const fetchCalls = [];
  let seq = 1;
  const uid = () => `reg-uuid-${seq++}`;
  const encryption = {
    encrypt: (v) => `enc:${v}`,
    decrypt: (v) => String(v || "").replace(/^enc:/, ""),
  };
  const repo = {
    createMerchant: async (d) => { const m = { id: uid(), ...d }; merchants.set(m.id, m); return m; },
    findMerchantById: async (id) => merchants.get(id) || null,
    createApplication: async (d) => { const a = { id: uid(), ...d }; applications.set(a.id, a); return a; },
    findApplicationById: async (id) => applications.get(id) || null,
    findProviderConfig: async ({ applicationId, provider, environment }) =>
      [...providerConfigs.values()].find(
        (c) => c.applicationId === applicationId && c.provider === provider && (!environment || c.environment === environment),
      ) || null,
    listProviderConfigs: async ({ provider } = {}) =>
      [...providerConfigs.values()].filter((c) => !provider || c.provider === provider),
    upsertProviderConfig: async ({ applicationId, provider, environment }, data) => {
      const k = `${applicationId}:${provider}:${environment}`;
      const saved = { id: providerConfigs.get(k)?.id || uid(), applicationId, provider, environment, ...providerConfigs.get(k), ...data };
      providerConfigs.set(k, saved);
      return saved;
    },
    createPayment: async (d) => { const p = { id: uid(), ...d }; payments.set(p.paymentId, p); return p; },
    findPaymentByPublicId: async (id) => payments.get(id) || null,
    findPaymentByProviderOrderId: async (orderId) =>
      [...payments.values()].find((p) => p.providerOrderId === orderId) || null,
    updatePaymentByPublicId: async (id, d) => { const p = { ...payments.get(id), ...d }; payments.set(id, p); return p; },
    createTransaction: async (d) => { transactions.push(d); return d; },
    createAttempt: async (d) => d,
    findWebhookEvent: async (p, id) => webhookEvents.get(`${p}:${id}`) || null,
    createWebhookEvent: async (d) => { const e = { id: uid(), ...d }; webhookEvents.set(`${d.provider}:${d.eventId}`, e); return e; },
    updateWebhookEvent: async (id, d) => d,
    createClientWebhook: async (d) => ({ id: uid(), ...d }),
    updateClientWebhook: async (id, d) => d,
  };
  const factory = {
    create: ({ provider, credentials }) => ({
      providerName: provider,
      createPayment: async ({ amount, currency }) => ({
        providerOrderId: `ord_${uid()}`,
        amount,
        currency,
        status: PAYMENT_STATUSES.INITIATED,
      }),
      verifyWebhook: async (rawBody, signature) => {
        const expected = crypto
          .createHmac("sha256", String(credentials?.webhookSecret || ""))
          .update(rawBody)
          .digest("hex");
        if (!credentials?.webhookSecret || signature !== expected) {
          const err = new Error("bad sig");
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
    httpFetch: async (url, opts) => { fetchCalls.push({ url, opts }); return { status: 200 }; },
  });
  return { service, repo, fetchCalls };
}

test("SEC-001: cross-tenant webhook forgery is rejected with 403 WEBHOOK_TENANT_MISMATCH", async () => {
  const { service, repo } = createWebhookTenantEnv();
  const mA = await service.createMerchant({ name: "Attacker Corp" });
  const mB = await service.createMerchant({ name: "Victim Corp" });
  const appA = (await service.createApplication({ merchantId: mA.id, name: "App A", environment: "TEST" })).application;
  const appB = (await service.createApplication({ merchantId: mB.id, name: "App B", environment: "TEST" })).application;

  await service.configureProvider({
    applicationId: appA.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_test_aaa", keySecret: "sec_a", webhookSecret: "attacker_secret", isActive: true },
  });
  await service.configureProvider({
    applicationId: appB.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_test_bbb", keySecret: "sec_b", webhookSecret: "victim_secret", isActive: true },
  });

  const victimPayment = await service.createPayment({ application: appB, input: { amount: 500, currency: "INR" } });
  const victimRecord = await repo.findPaymentByPublicId(victimPayment.paymentId);

  // Attacker signs a forged payment.captured webhook for Victim's order_id using Attacker's own webhook secret
  const forgedRaw = Buffer.from(JSON.stringify({
    id: "evt_forged_1",
    event: "payment.captured",
    order_id: victimRecord.providerOrderId,
  }));
  const forgedSig = crypto.createHmac("sha256", "attacker_secret").update(forgedRaw).digest("hex");

  await assert.rejects(
    () => service.handleProviderWebhook({ provider: "RAZORPAY", rawBody: forgedRaw, signature: forgedSig }),
    (err) => err.errorCode === "WEBHOOK_TENANT_MISMATCH" && err.statusCode === 403,
  );
  assert.equal((await repo.findPaymentByPublicId(victimPayment.paymentId)).status, PAYMENT_STATUSES.CREATED);

  // Legitimate webhook signed with Victim's secret succeeds
  const validRaw = Buffer.from(JSON.stringify({
    id: "evt_legit_1",
    event: "payment.captured",
    order_id: victimRecord.providerOrderId,
  }));
  const validSig = crypto.createHmac("sha256", "victim_secret").update(validRaw).digest("hex");
  const ok = await service.handleProviderWebhook({ provider: "RAZORPAY", rawBody: validRaw, signature: validSig });
  assert.equal(ok.status, "processed");
  assert.equal((await repo.findPaymentByPublicId(victimPayment.paymentId)).status, PAYMENT_STATUSES.SUCCESS);
});

test("SEC-002: AdminTwoFactorService.setup refuses to overwrite an already-enabled 2FA secret", async () => {
  let updated = false;
  const svc = new AdminTwoFactorService({
    dataSource: {
      query: async (sql) => {
        if (sql.includes("SELECT")) {
          return [{ user_id: "u1", enabled: true, secret_encrypted: "enc:existing" }];
        }
        updated = true;
        return [];
      },
    },
    encryptionService: { encrypt: (v) => `enc:${v}`, decrypt: (v) => v.replace(/^enc:/, "") },
  });
  await assert.rejects(
    () => svc.setup("u1", "admin@example.com"),
    (err) => err.errorCode === "TWO_FACTOR_ALREADY_ENABLED" && err.statusCode === 409,
  );
  assert.equal(updated, false);
});

test("SEC-005: JwtService isolates access vs refresh tokens and RefreshTokenUseCase preserves authTime and blocks disabled users", async () => {
  const jwtSvc = new JwtService();
  const access = jwtSvc.generateAccessToken({ userId: "u1", authTime: 1000 });
  const refresh = jwtSvc.generateRefreshToken({ userId: "u1", authTime: 1000 });

  assert.throws(() => jwtSvc.verifyAccessToken(refresh), /REFRESH_TOKEN_NOT_ALLOWED/);
  assert.throws(() => jwtSvc.verifyRefreshToken(access), /ACCESS_TOKEN_NOT_ALLOWED/);

  let deletedHash = null;
  const makeUseCase = (isActive) =>
    new RefreshTokenUseCase({
      adminSessionRepository: {
        findByRefreshTokenHash: async () => ({ expiresAt: new Date(Date.now() + 60000) }),
        deleteByRefreshTokenHash: async (h) => { deletedHash = h; },
        create: async () => ({}),
      },
      jwtService: jwtSvc,
      adminAuthRepository: {
        findById: async () => ({ id: "u1", email: "a@b.com", platformRole: "PLATFORM_ADMIN", isActive }),
      },
      tokenHashService: { hash: (t) => `h:${t.slice(0, 8)}` },
    });

  const ok = await makeUseCase(true).execute(refresh);
  assert.equal(jwtSvc.verifyAccessToken(ok.accessToken).authTime, 1000);
  assert.equal(jwtSvc.verifyRefreshToken(ok.refreshToken).authTime, 1000);

  await assert.rejects(
    () => makeUseCase(false).execute(refresh),
    (err) => err.errorCode === "ACCOUNT_DISABLED" && err.statusCode === 403,
  );
  assert.ok(deletedHash);
});

test("SEC-006: public receipt PDF omits raw email/phone PII", async () => {
  const pdfBuffer = await generatePaymentReceiptPdf({
    payment: {
      paymentId: "pay_shv_testpii123",
      referenceId: "REF-1",
      amount: 100,
      currency: "INR",
      status: "SUCCESS",
      customerName: "Rakesh Kumar",
      customerEmail: "secret.customer@example.com",
      customerPhone: "9876543210",
      environment: "LIVE",
      provider: "RAZORPAY",
      createdAt: new Date(),
    },
    merchant: { name: "Shaivik Technologies" },
    includeProviderIds: false,
  });
  assert.ok(Buffer.isBuffer(pdfBuffer) && pdfBuffer.length > 500);
  const raw = pdfBuffer.toString("latin1");
  assert.equal(raw.includes("secret.customer@example.com"), false);
  assert.equal(raw.includes("9876543210"), false);
});

test("SEC-007: webhook URL validator blocks private/loopback hosts even in TEST mode and delivery disables redirects", async () => {
  delete process.env.ALLOW_LOCAL_WEBHOOKS_IN_TEST;
  assert.equal(isValidWebhookTargetUrl("http://127.0.0.1:3000/hook", { environment: "TEST" }), false);
  assert.equal(isValidWebhookTargetUrl("http://10.0.0.5/hook", { environment: "TEST" }), false);
  assert.equal(isValidWebhookTargetUrl("http://localhost:8080/hook", { environment: "TEST" }), false);
  assert.equal(isValidWebhookTargetUrl("https://client.example.com/hook", { environment: "TEST" }), true);

  const { service, repo, fetchCalls } = createWebhookTenantEnv();
  const m = await service.createMerchant({ name: "WH Corp" });
  const app = (await service.createApplication({
    merchantId: m.id,
    name: "WH App",
    environment: "TEST",
    clientWebhookUrl: "https://client.example.com/webhook",
  })).application;
  await service.configureProvider({
    applicationId: app.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_test_w", keySecret: "sec_w", webhookSecret: "wh_w", isActive: true },
  });
  const pay = await service.createPayment({ application: app, input: { amount: 100 } });
  const payRecord = await repo.findPaymentByPublicId(pay.paymentId);
  await service.dispatchClientWebhook(payRecord, "payment.success");
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].opts.redirect, "error");
});

test("SEC-008: InvoiceService never falls back to another tenant's WhatsApp connection", async () => {
  let calledGlobal = false;
  let queriedTenantTable = false;
  const svc = new InvoiceService({
    dataSource: {
      query: async (sql) => {
        if (String(sql).includes("FROM whatsapp_connections")) queriedTenantTable = true;
        return [];
      },
    },
    whatsappConnectionRepository: {
      findConnectedEvolutionByOrganizationId: async () => null,
      findConnectedEvolution: async () => { calledGlobal = true; return { id: "other-org", metadata: { evolution: { instanceName: "victim" } } }; },
      toDomain: (r) => r,
    },
    evolutionWhatsappProvider: {
      sendMedia: async () => { throw new Error("should not send"); },
      fetchInstances: async () => { throw new Error("should not enumerate live instances"); },
    },
  });
  const res = await svc.deliverInvoiceToWhatsapp({
    invoiceRecord: { id: "inv-1" },
    organizationId: "org-a",
    customer: { phone: "9876543210" },
    pdfBuffer: Buffer.from("pdf"),
    pdfFileName: "test.pdf",
    invoiceNumber: "INV-1",
    planName: "Pro",
    totalPaidStr: "₹100",
    subscriptionPeriodStr: "today",
  });
  assert.equal(res.sent, false);
  assert.equal(calledGlobal, false);
  assert.equal(queriedTenantTable, false);
});

test("SEC-009: workspace MEMBER cannot download backups or initiate billing checkout", async () => {
  const wsCtrl = new WorkspaceSettingsController({
    organizationBackupService: { download: async () => ({ filename: "b.gz", body: Buffer.from("x") }) },
  });
  let status = 200;
  const res = {
    status(c) { status = c; return this; },
    json() { return this; },
    setHeader() {},
    send() {},
  };
  await wsCtrl.downloadStoredBackup(
    { context: { organization: { id: "org-1" }, membership: { role: "MEMBER" } }, params: { backupId: "b1" } },
    res,
    () => {},
  );
  assert.equal(status, 403);

  const payCtrl = new PaymentController({});
  let payErr = null;
  await payCtrl.createSubscriptionCheckout(
    {
      context: { organization: { id: "org-1" }, membership: { role: "MEMBER" }, user: {} },
      body: { planId: "plan-1" },
    },
    res,
    (e) => { payErr = e; },
  );
  assert.equal(payErr?.errorCode, "BILLING_ADMIN_REQUIRED");
  assert.equal(payErr?.statusCode, 403);
});

test("SEC-010: createSerializedImageName blocks HTML/JS/SVG extensions and LocalStorageProvider stays inside root", async () => {
  assert.equal(createSerializedImageName("100", "evil.html", "image/png"), "100.png");
  assert.equal(createSerializedImageName("101", "shell.js", "image/jpeg"), "101.jpg");
  assert.equal(createSerializedImageName("102", "xss.svg", "image/png"), "102.png");

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "shaivik-upload-sec-"));
  try {
    const provider = new LocalStorageProvider();
    provider.basePath = tmpRoot;
    const stored = await provider.upload({
      buffer: Buffer.from("hello"),
      originalName: "../../escape.txt",
      purpose: "../../bad_purpose",
    });
    assert.ok(stored.key.startsWith(tmpRoot + path.sep));
    assert.equal(stored.url.includes(".."), false);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test("SEC-011: sanitizeRequestBodyMiddleware drops prototype pollution keys", () => {
  const polluted = JSON.parse('{"safe":"ok","__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}}}');
  const req = { body: polluted, query: {}, params: {} };
  sanitizeRequestBodyMiddleware(req, {}, () => {});
  assert.equal(req.body.safe, "ok");
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(req.body, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(req.body, "constructor"), false);
});

test("SEC-012: BootstrapAdminUseCase rejects wrong or empty setup tokens safely", async () => {
  const uc = new BootstrapAdminUseCase({
    adminAuthRepository: { findActivePlatformAdmin: async () => null },
  });
  await assert.rejects(
    () => uc.execute({ setupToken: "", name: "A", email: "a@b.com", password: "Password123!" }),
    (err) => err.errorCode === "INVALID_SETUP_TOKEN" && err.statusCode === 401,
  );
  await assert.rejects(
    () => uc.execute({ setupToken: "wrong-token", name: "A", email: "a@b.com", password: "Password123!" }),
    (err) => err.errorCode === "INVALID_SETUP_TOKEN" && err.statusCode === 401,
  );
});

test("SEC-015: confirmPayment refuses to cancel a payment in PROCESSING state", async () => {
  const { service } = createWebhookTenantEnv();
  const m = await service.createMerchant({ name: "Cancel Corp" });
  const app = (await service.createApplication({ merchantId: m.id, name: "Cancel App", environment: "TEST" })).application;
  await service.configureProvider({
    applicationId: app.id,
    provider: "RAZORPAY",
    input: { keyId: "rzp_test_c", keySecret: "sec_c", isActive: true },
  });
  const pay = await service.createPayment({ application: app, input: { amount: 100 } });
  await service.repo.updatePaymentByPublicId(pay.paymentId, { status: PAYMENT_STATUSES.PROCESSING });
  await assert.rejects(
    () => service.confirmPayment(pay.paymentId, { cancelled: true }),
    (err) => err.errorCode === "PAYMENT_CANCEL_NOT_ALLOWED" && err.statusCode === 409,
  );
});

test("SEC-016: OrganizationDataExportService neutralizes CSV formula injection", async () => {
  const svc = new OrganizationDataExportService({});
  svc.createSnapshot = async () => ({
    organization: { id: "o1", name: "Org", slug: "org" },
    generatedAt: "2026-01-01T00:00:00Z",
    manifest: { recordCount: 1, checksum: { value: "abc" } },
    tables: { '=CMD|calc': [{ id: "=1+1", name: "@SUM(A1)" }] },
  });
  const dl = await svc.createDownload("o1", "csv");
  assert.ok(dl.body.includes('"\'=CMD|calc"'));
  assert.ok(dl.body.includes('"\'=1+1"'));
});
