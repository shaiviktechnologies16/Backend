import crypto from "node:crypto";
import { AppError } from "../../../../common/errors/AppError.js";
import {
  MAX_CLIENT_WEBHOOK_ATTEMPTS,
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  REFUND_STATUSES,
  SUPPORTED_CURRENCIES,
  UPI_CHANNELS,
  WEBHOOK_DELIVERY_STATUSES,
  normalizePaymentMethod,
  normalizeUpiChannel,
} from "../../domain/constants/payment-statuses.js";
import {
  assertValidPaymentTransition,
  canTransitionPaymentStatus,
} from "../../domain/services/payment-state-machine.js";
import {
  DEFAULT_PAYMENT_LIMITS,
  DEFAULT_WEBHOOK_SECRET_GRACE_HOURS,
  PAYMENT_AUDIT_ACTIONS,
} from "../../domain/constants/payment-permissions.js";
import { PaymentSecurityAlertService } from "../../domain/services/payment-security-alerts.service.js";
import { validatePaymentEnvironment } from "../../infrastructure/services/payment-env-validator.js";
import {
  appendPaymentIdToUrl,
  computeIdempotencyPayloadHash,
  generateAppApiKey,
  generateAppSecret,
  generateDeliveryId,
  generateMerchantCode,
  generatePaymentId,
  generateRefundId,
  hashIp,
  hashSecret,
  isValidRedirectUrl,
  isValidWebhookTargetUrl,
  maskSecret,
  normalizeOrigin,
  roundMoney,
  signShaivikWebhook,
  toMinorUnits,
  validateMetadataPayload,
  validatePaymentAmountPrecision,
  verifySecretHash,
} from "../../domain/services/payment-security.utils.js";
import { logPaymentEvent } from "../../domain/services/payment-logger.js";
import {
  resolveSafeHttpTarget,
  safeHttpRequest,
} from "../../../../common/utils/safe-http-request.util.js";
import {
  UpiProviderRouter,
  isSafePreInitiationError,
} from "./upi-provider-router.service.js";
import {
  getProviderDefaultCapabilities,
  hasRequiredCredentials,
  normalizeProviderName,
} from "../../infrastructure/providers/payment-provider.factory.js";

const WEBHOOK_BACKOFF_MINUTES = Object.freeze([1, 5, 15, 60]);
const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 401, 403, 404, 410]);

const PAYMENT_STATUS_TO_WEBHOOK_EVENT = Object.freeze({
  [PAYMENT_STATUSES.SUCCESS]: "payment.success",
  [PAYMENT_STATUSES.FAILED]: "payment.failed",
  [PAYMENT_STATUSES.CANCELLED]: "payment.cancelled",
  [PAYMENT_STATUSES.EXPIRED]: "payment.expired",
  [PAYMENT_STATUSES.PARTIALLY_REFUNDED]: "payment.partially_refunded",
  [PAYMENT_STATUSES.REFUNDED]: "payment.refunded",
});

const checkoutTokenSecret = () =>
  String(process.env.PAYMENT_CHECKOUT_TOKEN_SECRET || process.env.ENCRYPTION_KEY || "").trim();

const encodeTokenPart = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const decodeTokenPart = (value) => JSON.parse(Buffer.from(value, "base64url").toString("utf8"));

export function signCheckoutAccessToken({ paymentId, applicationId, environment, ttlSeconds = 30 * 60 }) {
  const secret = checkoutTokenSecret();
  if (secret.length < 32) throw new AppError("Secure checkout token signing is not configured.", 503, "CHECKOUT_TOKEN_UNAVAILABLE");
  const payload = encodeTokenPart({
    paymentId: String(paymentId),
    applicationId: String(applicationId),
    environment: String(environment || "TEST").toUpperCase(),
    action: "checkout",
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyCheckoutAccessToken(token, { paymentId, applicationId, environment }) {
  const secret = checkoutTokenSecret();
  if (secret.length < 32 || typeof token !== "string") return false;
  const [payloadPart, signaturePart] = token.split(".");
  if (!payloadPart || !signaturePart) return false;
  const expected = crypto.createHmac("sha256", secret).update(payloadPart).digest();
  const supplied = Buffer.from(signaturePart, "base64url");
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return false;
  try {
    const payload = decodeTokenPart(payloadPart);
    return payload.action === "checkout" && payload.exp > Math.floor(Date.now() / 1000) &&
      String(payload.paymentId) === String(paymentId) &&
      String(payload.applicationId) === String(applicationId) &&
      String(payload.environment).toUpperCase() === String(environment).toUpperCase();
  } catch {
    return false;
  }
}

export class ShaivikPaymentsService {
  constructor({
    repository,
    providerFactory,
    encryptionService,
    checkoutBaseUrl,
    auditLogFn = null,
    httpFetch = globalThis.fetch,
    securityAlerts = null,
    onPaymentSuccess = null,
    onPaymentRefunded = null,
  }) {
    this.repo = repository;
    this.providerFactory = providerFactory;
    this.encryption = encryptionService;
    this.checkoutBaseUrl = (
      checkoutBaseUrl ||
      process.env.SHAIVIK_PAY_BASE_URL ||
      process.env.FRONTEND_URL ||
      "http://localhost:3001"
    ).replace(/\/+$/, "");
    this.auditLogFn = auditLogFn;
    this.httpFetch = httpFetch;
    this.securityAlerts = securityAlerts || new PaymentSecurityAlertService();
    this.onPaymentSuccess = onPaymentSuccess;
    this.onPaymentRefunded = onPaymentRefunded;
    this._lastQrPollAt = new Map();
    this._refundLocks = new Map();
    this.twoFactorLoginChallengeEnabled = false;
    this.csrfProtectionEnabled = false;
    this.securityHeadersEnabled = false;
    this.rateLimitingEnabled = false;
    this.router = new UpiProviderRouter({
      repository,
      providerFactory,
      encryptionService,
    });
  }

  async #audit(action, payload = {}) {
    if (this.repo.createAuditLog) {
      try {
        await this.repo.createAuditLog({
          actorUserId: payload.actorUserId || null,
          merchantId: payload.merchantId || null,
          applicationId: payload.applicationId || null,
          paymentId: payload.paymentId || null,
          action,
          requestId: payload.requestId || null,
          metadata: payload.metadata || payload || null,
        });
      } catch {
        // Non-blocking audit persistence
      }
    }
    if (typeof this.auditLogFn === "function") {
      try {
        await this.auditLogFn(action, payload);
      } catch {
        // Non-blocking audit hook
      }
    }
  }

  #buildCheckoutUrl(paymentId, applicationId = null, environment = "TEST") {
    const token = applicationId
      ? signCheckoutAccessToken({ paymentId, applicationId, environment })
      : null;
    const suffix = token ? `?access_token=${encodeURIComponent(token)}` : "";
    return `${this.checkoutBaseUrl}/pay/${encodeURIComponent(paymentId)}${suffix}`;
  }

  async verifyCheckoutAccess(paymentId, token) {
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment || !verifyCheckoutAccessToken(token, payment)) {
      throw new AppError("Payment checkout access is invalid or expired.", 404, "PAYMENT_NOT_FOUND");
    }
    return payment;
  }

  #safeApp(app) {
    if (!app) return null;
    return {
      id: app.id,
      merchantId: app.merchantId,
      name: app.name,
      environment: app.environment,
      apiKey: app.apiKey,
      clientWebhookUrl: app.clientWebhookUrl,
      allowedOrigins: Array.isArray(app.allowedOrigins) ? app.allowedOrigins : [],
      defaultSuccessUrl: app.defaultSuccessUrl,
      defaultFailureUrl: app.defaultFailureUrl,
      enabledMethods: Array.isArray(app.enabledMethods)
        ? app.enabledMethods
        : ["UPI", "CARD", "NET_BANKING"],
      routingMode: app.routingMode || "PRIORITY",
      fixedProvider: app.fixedProvider || null,
      secretVersion: Number(app.secretVersion || 1),
      rotatedAt: app.rotatedAt || null,
      lastUsedAt: app.lastUsedAt || null,
      hasWebhookSecret: Boolean(app.webhookSecretEncrypted),
      minPaymentAmount: Number(app.minPaymentAmount ?? DEFAULT_PAYMENT_LIMITS.minPaymentAmount),
      maxPaymentAmount: Number(app.maxPaymentAmount ?? DEFAULT_PAYMENT_LIMITS.maxPaymentAmount),
      maxRefundAmount: Number(app.maxRefundAmount ?? DEFAULT_PAYMENT_LIMITS.maxRefundAmount),
      maxDailyPaymentVolume: Number(app.maxDailyPaymentVolume ?? DEFAULT_PAYMENT_LIMITS.maxDailyPaymentVolume),
      maxDailyRefundVolume: Number(app.maxDailyRefundVolume ?? DEFAULT_PAYMENT_LIMITS.maxDailyRefundVolume),
      refundApprovalRequiredAbove:
        app.refundApprovalRequiredAbove !== null && app.refundApprovalRequiredAbove !== undefined
          ? Number(app.refundApprovalRequiredAbove)
          : null,
      isActive: Boolean(app.isActive),
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
    };
  }

  #safeProviderConfig(cfg) {
    if (!cfg) return null;
    const normProvider = normalizeProviderName(cfg.provider);
    const hasKeyId = Boolean(cfg.keyIdEncrypted || cfg.keyIdMasked);
    const hasKeySecret = Boolean(cfg.keySecretEncrypted);
    const defaultCaps = getProviderDefaultCapabilities(normProvider);
    const capabilities =
      cfg.capabilities && typeof cfg.capabilities === "object"
        ? { ...defaultCaps, ...cfg.capabilities }
        : defaultCaps;

    let healthStatus = cfg.healthStatus || "CONFIGURED";
    if (!cfg.isActive) {
      healthStatus = "DISABLED";
    } else if (!hasKeyId && !hasKeySecret) {
      healthStatus = "NOT_CONFIGURED";
    } else if (hasKeyId !== hasKeySecret) {
      healthStatus = "CONFIGURATION_ERROR";
    } else if (!["HEALTHY", "DEGRADED", "CONFIGURED"].includes(healthStatus)) {
      healthStatus = "CONFIGURED";
    }

    return {
      id: cfg.id,
      applicationId: cfg.applicationId,
      provider: normProvider,
      environment: cfg.environment,
      priority: Number(cfg.priority ?? 1),
      keyIdMasked: cfg.keyIdMasked || "••••••••",
      keySecretConfigured: hasKeySecret,
      webhookConnected: Boolean(cfg.webhookConnected || cfg.webhookSecretEncrypted),
      secretVersion: Number(cfg.secretVersion || 1),
      rotatedAt: cfg.rotatedAt || null,
      certificationStatus:
        cfg.certificationStatus || (hasKeyId && hasKeySecret ? "CONFIGURED" : "NOT_CONFIGURED"),
      dynamicQrAvailable:
        cfg.dynamicQrAvailable !== undefined
          ? Boolean(cfg.dynamicQrAvailable)
          : Boolean(capabilities.dynamicQr),
      healthStatus,
      capabilities,
      lastLatencyMs: cfg.lastLatencyMs ?? null,
      lastHealthCheckAt: cfg.lastHealthCheckAt ?? null,
      upiIntentEnabled: cfg.upiIntentEnabled !== false && Boolean(capabilities.upiIntent),
      dynamicQrEnabled: cfg.dynamicQrEnabled !== false && Boolean(capabilities.dynamicQr),
      refundsEnabled: cfg.refundsEnabled !== false && Boolean(capabilities.refunds),
      enabledMethods: Array.isArray(cfg.enabledMethods)
        ? cfg.enabledMethods
        : ["UPI", "CARD", "NET_BANKING"],
      isActive: Boolean(cfg.isActive),
      isPrimary: Boolean(cfg.isPrimary),
      createdAt: cfg.createdAt,
      updatedAt: cfg.updatedAt,
    };
  }

  #safePublicPayment(payment) {
    return {
      paymentId: payment.paymentId,
      referenceId: payment.referenceId || null,
      description: payment.description || null,
      amount: Number(payment.amount),
      currency: payment.currency,
      status: payment.status,
      paymentMethod: normalizePaymentMethod(payment.paymentMethod) || null,
      paymentChannel:
        payment.paymentChannel || normalizeUpiChannel(payment.upiApp) || null,
      upiApp: payment.paymentChannel || payment.upiApp || null,
      refundedAmount: Number(payment.refundedAmount || 0),
      failureReason: payment.failureReason || null,
      paidAt: payment.paidAt || null,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }

  #getProviderInstance(providerConfig) {
    return this.router.createAdapterFromConfig(providerConfig);
  }

  // ---- Authentication ----
  async authenticateApplication(apiKey, apiSecret, originHeader = null, { clientIp = null } = {}) {
    if (!apiKey || !apiSecret) {
      this.securityAlerts.record("invalid_api_credentials", { reason: "missing_credentials" });
      throw new AppError(
        "Missing Shaivik payment API credentials.",
        401,
        "INVALID_API_CREDENTIALS",
      );
    }

    const app = await this.repo.findApplicationByApiKey(String(apiKey).trim());
    if (!app || !verifySecretHash(apiSecret, app.apiSecretHash)) {
      this.securityAlerts.record("invalid_api_credentials", { reason: "invalid_credentials" });
      throw new AppError(
        "Invalid Shaivik payment API key or secret.",
        401,
        "INVALID_API_CREDENTIALS",
      );
    }

    if (!app.isActive) {
      throw new AppError(
        "Payment application is disabled.",
        403,
        "APPLICATION_DISABLED",
      );
    }

    if (originHeader && Array.isArray(app.allowedOrigins) && app.allowedOrigins.length > 0) {
      const normalizedOrigin = normalizeOrigin(originHeader);
      const allowed = app.allowedOrigins.map((o) => normalizeOrigin(o)).filter(Boolean);
      if (!normalizedOrigin || !allowed.includes(normalizedOrigin)) {
        throw new AppError(
          "Request origin is not allowed for this payment application.",
          403,
          "ORIGIN_NOT_ALLOWED",
        );
      }
    }

    if (this.repo.updateApplication) {
      const ipHash = clientIp ? hashIp(clientIp) : app.lastUsedIpHash || null;
      await this.repo.updateApplication(app.id, {
        lastUsedAt: new Date(),
        ...(ipHash ? { lastUsedIpHash: ipHash } : {}),
      });
    }

    return app;
  }

  // ---- Merchants ----
  async createMerchant(input) {
    const name = String(input?.name || "").trim();
    if (!name) throw new AppError("Merchant name is required.", 400, "INVALID_MERCHANT_NAME");
    const merchant = await this.repo.createMerchant({
      merchantCode: generateMerchantCode(),
      organizationId: input.organizationId || null,
      name,
      displayName: input.displayName ? String(input.displayName).trim() : name,
      logoUrl: input.logoUrl || null,
      email: input.email || null,
      phone: input.phone || null,
      websiteUrl: input.websiteUrl || null,
      status: input.status || "ACTIVE",
      metadata: input.metadata || null,
    });
    await this.#audit("PAYMENT_MERCHANT_CREATED", { merchantId: merchant.id, name });
    return merchant;
  }

  async listMerchants() {
    const [merchants, apps, paymentList] = await Promise.all([
      this.repo.listMerchants(),
      this.repo.listApplications(),
      this.repo.listPayments({ limit: 200 }),
    ]);

    return merchants.map((m) => {
      const merchantApps = apps.filter((a) => a.merchantId === m.id);
      const merchantPayments = paymentList.items.filter((p) => p.merchantId === m.id);
      const successPayments = merchantPayments.filter((p) =>
        [PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED].includes(p.status),
      );
      const volume = successPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      return {
        ...m,
        applicationCount: merchantApps.length,
        transactionCount: merchantPayments.length,
        paymentVolume: Number(volume.toFixed(2)),
      };
    });
  }

  async updateMerchant(id, input) {
    const existing = await this.repo.findMerchantById(id);
    if (!existing) throw new AppError("Merchant not found.", 404, "MERCHANT_NOT_FOUND");
    const updated = await this.repo.updateMerchant(id, {
      ...(input.name !== undefined ? { name: String(input.name).trim() } : {}),
      ...(input.displayName !== undefined ? { displayName: input.displayName ? String(input.displayName).trim() : null } : {}),
      ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl || null } : {}),
      ...(input.email !== undefined ? { email: input.email || null } : {}),
      ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
      ...(input.websiteUrl !== undefined ? { websiteUrl: input.websiteUrl || null } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    });
    await this.#audit("PAYMENT_MERCHANT_UPDATED", { merchantId: id });
    return updated;
  }

  // ---- Applications ----
  async createApplication(input) {
    const merchant = await this.repo.findMerchantById(input.merchantId);
    if (!merchant) throw new AppError("Merchant not found.", 404, "MERCHANT_NOT_FOUND");

    const name = String(input.name || "").trim();
    if (!name) throw new AppError("Application name is required.", 400, "INVALID_APP_NAME");

    const environment = String(input.environment || "TEST").toUpperCase() === "LIVE" ? "LIVE" : "TEST";
    if (
      input.clientWebhookUrl &&
      !isValidWebhookTargetUrl(input.clientWebhookUrl, { environment })
    ) {
      throw new AppError(
        "Client webhook URL must be a valid HTTPS URL (no localhost/private targets in LIVE).",
        400,
        "INVALID_WEBHOOK_URL",
      );
    }
    const apiKey = generateAppApiKey(environment);
    const apiSecret = generateAppSecret("shv_sec");
    const webhookSecret = generateAppSecret("whsec_shv");

    const app = await this.repo.createApplication({
      merchantId: merchant.id,
      name,
      environment,
      apiKey,
      apiSecretHash: hashSecret(apiSecret),
      webhookSecretEncrypted: this.encryption.encrypt(webhookSecret),
      clientWebhookUrl: input.clientWebhookUrl || null,
      allowedOrigins: Array.isArray(input.allowedOrigins) ? input.allowedOrigins : [],
      defaultSuccessUrl: input.defaultSuccessUrl || null,
      defaultFailureUrl: input.defaultFailureUrl || null,
      enabledMethods: Array.isArray(input.enabledMethods) && input.enabledMethods.length
        ? input.enabledMethods
        : ["UPI", "CARD", "NET_BANKING"],
      routingMode: ["PRIORITY", "FIXED"].includes(String(input.routingMode || "").toUpperCase())
        ? String(input.routingMode).toUpperCase()
        : "PRIORITY",
      fixedProvider: input.fixedProvider ? normalizeProviderName(input.fixedProvider) : null,
      isActive: input.isActive !== false,
    });

    await this.#audit("PAYMENT_APPLICATION_CREATED", {
      applicationId: app.id,
      merchantId: merchant.id,
      environment,
    });

    // Credentials returned ONLY once on creation
    return {
      application: this.#safeApp(app),
      credentials: {
        apiKey,
        apiSecret,
        webhookSecret,
      },
    };
  }

  async rotateApplicationCredentials(id, { actorUserId = null, requestId = null } = {}) {
    const existing = await this.repo.findApplicationById(id);
    if (!existing) throw new AppError("Application not found.", 404, "APPLICATION_NOT_FOUND");

    const apiKey = generateAppApiKey(existing.environment);
    const apiSecret = generateAppSecret("shv_sec");
    const webhookSecret = generateAppSecret("whsec_shv");
    const nextVersion = Number(existing.secretVersion || 1) + 1;
    const rotatedAt = new Date();
    const graceExpiresAt = new Date(
      Date.now() + DEFAULT_WEBHOOK_SECRET_GRACE_HOURS * 60 * 60 * 1000,
    );

    const updated = await this.repo.updateApplication(id, {
      apiKey,
      apiSecretHash: hashSecret(apiSecret),
      previousWebhookSecretEncrypted: existing.webhookSecretEncrypted || null,
      previousWebhookSecretExpiresAt: existing.webhookSecretEncrypted ? graceExpiresAt : null,
      webhookSecretEncrypted: this.encryption.encrypt(webhookSecret),
      secretVersion: nextVersion,
      rotatedAt,
    });

    this.securityAlerts.record("credential_rotation", {
      applicationId: id,
      merchantId: existing.merchantId,
      secretVersion: nextVersion,
    });

    await this.#audit(PAYMENT_AUDIT_ACTIONS.API_CREDENTIAL_ROTATED, {
      actorUserId,
      requestId,
      merchantId: existing.merchantId,
      applicationId: id,
      secretVersion: nextVersion,
    });
    await this.#audit(PAYMENT_AUDIT_ACTIONS.WEBHOOK_SECRET_ROTATED, {
      actorUserId,
      requestId,
      merchantId: existing.merchantId,
      applicationId: id,
      secretVersion: nextVersion,
      graceExpiresAt: graceExpiresAt.toISOString(),
    });

    return {
      application: this.#safeApp(updated),
      credentials: { apiKey, apiSecret, webhookSecret, secretVersion: nextVersion },
    };
  }

  async listApplications(filter = {}) {
    const [apps, merchants, providers] = await Promise.all([
      this.repo.listApplications(filter),
      this.repo.listMerchants(),
      this.repo.listProviderConfigs(),
    ]);
    const merchantMap = new Map(merchants.map((m) => [m.id, m]));
    return apps.map((app) => ({
      ...this.#safeApp(app),
      merchantName: merchantMap.get(app.merchantId)?.name || "Unknown",
      providers: providers
        .filter((p) => p.applicationId === app.id)
        .map((p) => this.#safeProviderConfig(p)),
    }));
  }

  async updateApplication(id, input) {
    const existing = await this.repo.findApplicationById(id);
    if (!existing) throw new AppError("Application not found.", 404, "APPLICATION_NOT_FOUND");
    const nextEnv =
      input.environment !== undefined
        ? String(input.environment).toUpperCase() === "LIVE"
          ? "LIVE"
          : "TEST"
        : existing.environment;
    if (nextEnv === "LIVE" && (input.isActive === true || existing.isActive) && existing.environment !== "LIVE") {
      const readiness = await this.getProductionReadiness(id);
      if (readiness.status === "BLOCKED") {
        await this.#audit(PAYMENT_AUDIT_ACTIONS.LIVE_ACTIVATION_BLOCKED, {
          applicationId: id,
          merchantId: existing.merchantId,
          failedChecks: readiness.checks.filter((c) => c.required && !c.passed).map((c) => c.key),
        });
        throw new AppError(
          "Cannot activate LIVE mode until all required production readiness checks pass.",
          400,
          "LIVE_ACTIVATION_BLOCKED",
        );
      }
    }
    if (
      input.clientWebhookUrl &&
      !isValidWebhookTargetUrl(input.clientWebhookUrl, { environment: nextEnv })
    ) {
      throw new AppError(
        "Client webhook URL must be a valid HTTPS URL (no localhost/private targets in LIVE).",
        400,
        "INVALID_WEBHOOK_URL",
      );
    }
    const updated = await this.repo.updateApplication(id, {
      ...(input.name !== undefined ? { name: String(input.name).trim() } : {}),
      ...(input.environment !== undefined ? { environment: nextEnv } : {}),
      ...(input.clientWebhookUrl !== undefined ? { clientWebhookUrl: input.clientWebhookUrl || null } : {}),
      ...(input.allowedOrigins !== undefined ? { allowedOrigins: Array.isArray(input.allowedOrigins) ? input.allowedOrigins : [] } : {}),
      ...(input.defaultSuccessUrl !== undefined ? { defaultSuccessUrl: input.defaultSuccessUrl || null } : {}),
      ...(input.defaultFailureUrl !== undefined ? { defaultFailureUrl: input.defaultFailureUrl || null } : {}),
      ...(input.enabledMethods !== undefined ? { enabledMethods: Array.isArray(input.enabledMethods) ? input.enabledMethods : existing.enabledMethods } : {}),
      ...(input.routingMode !== undefined ? { routingMode: ["PRIORITY", "FIXED"].includes(String(input.routingMode).toUpperCase()) ? String(input.routingMode).toUpperCase() : existing.routingMode } : {}),
      ...(input.fixedProvider !== undefined ? { fixedProvider: input.fixedProvider ? normalizeProviderName(input.fixedProvider) : null } : {}),
      ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
    });
    await this.#audit("PAYMENT_APPLICATION_UPDATED", { applicationId: id });
    return this.#safeApp(updated);
  }

  // ---- Provider Configs ----
  async configureProvider({ applicationId, provider, input }) {
    const app = await this.repo.findApplicationById(applicationId);
    if (!app) throw new AppError("Application not found.", 404, "APPLICATION_NOT_FOUND");

    const normalizedProvider = normalizeProviderName(provider || PAYMENT_PROVIDERS.RAZORPAY);
    const environment = String(input.environment || app.environment || "TEST").toUpperCase() === "LIVE" ? "LIVE" : "TEST";
    const existing = await this.repo.findProviderConfig({
      applicationId,
      provider: normalizedProvider,
      environment,
    });

    const defaultCaps = getProviderDefaultCapabilities(normalizedProvider);
    const patch = {
      enabledMethods: Array.isArray(input.enabledMethods) && input.enabledMethods.length
        ? input.enabledMethods.map((m) => normalizePaymentMethod(m) || m)
        : existing?.enabledMethods || ["UPI", "CARD", "NET_BANKING"],
      priority: Number.isFinite(Number(input.priority)) ? Math.max(1, Number(input.priority)) : existing?.priority ?? 1,
      capabilities: input.capabilities && typeof input.capabilities === "object"
        ? { ...defaultCaps, ...input.capabilities }
        : existing?.capabilities || defaultCaps,
      upiIntentEnabled: input.upiIntentEnabled !== undefined ? Boolean(input.upiIntentEnabled) : existing?.upiIntentEnabled !== false,
      dynamicQrEnabled: input.dynamicQrEnabled !== undefined ? Boolean(input.dynamicQrEnabled) : existing?.dynamicQrEnabled !== false,
      refundsEnabled: input.refundsEnabled !== undefined ? Boolean(input.refundsEnabled) : existing?.refundsEnabled !== false,
      isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
      isPrimary: input.isPrimary !== undefined ? Boolean(input.isPrimary) : existing?.isPrimary ?? false,
    };

    const incomingKeyId = input.keyId || input.clientId || input.mid;
    const incomingKeySecret = input.keySecret || input.clientSecret || input.merchantKey;

    // Validate Razorpay key prefix against environment (validation only, never source of truth)
    if (
      normalizedProvider === PAYMENT_PROVIDERS.RAZORPAY &&
      incomingKeyId &&
      !String(incomingKeyId).includes("••••")
    ) {
      const trimmedKey = String(incomingKeyId).trim();
      if (environment === "LIVE" && trimmedKey.startsWith("rzp_test_")) {
        throw new AppError(
          "Cannot configure a LIVE Razorpay provider with a TEST key (rzp_test_*).",
          400,
          "PROVIDER_CREDENTIAL_ENVIRONMENT_MISMATCH",
        );
      }
      if (environment === "TEST" && trimmedKey.startsWith("rzp_live_")) {
        throw new AppError(
          "Cannot configure a TEST Razorpay provider with a LIVE key (rzp_live_*).",
          400,
          "PROVIDER_CREDENTIAL_ENVIRONMENT_MISMATCH",
        );
      }
    }

    if (incomingKeyId && !String(incomingKeyId).includes("••••")) {
      patch.keyIdEncrypted = this.encryption.encrypt(String(incomingKeyId).trim());
      patch.keyIdMasked = maskSecret(String(incomingKeyId).trim());
    }
    if (incomingKeySecret && !String(incomingKeySecret).includes("••••")) {
      patch.keySecretEncrypted = this.encryption.encrypt(String(incomingKeySecret).trim());
    }
    if (input.webhookSecret && !String(input.webhookSecret).includes("••••")) {
      if (existing?.webhookSecretEncrypted) {
        patch.previousWebhookSecretEncrypted = existing.webhookSecretEncrypted;
        patch.previousWebhookSecretExpiresAt = new Date(
          Date.now() + DEFAULT_WEBHOOK_SECRET_GRACE_HOURS * 60 * 60 * 1000,
        );
      }
      patch.webhookSecretEncrypted = this.encryption.encrypt(String(input.webhookSecret).trim());
      patch.webhookConnected = true;
      patch.secretVersion = Number(existing?.secretVersion || 1) + 1;
      patch.rotatedAt = new Date();
    }

    if (input.config && typeof input.config === "object") {
      let existingExtra = {};
      if (existing?.configEncrypted) {
        try {
          existingExtra = JSON.parse(this.encryption.decrypt(existing.configEncrypted) || "{}");
        } catch {
          existingExtra = {};
        }
      }
      const mergedExtra = { ...existingExtra };
      for (const [k, v] of Object.entries(input.config)) {
        if (v !== undefined && v !== null && !String(v).includes("••••")) {
          mergedExtra[k] = typeof v === "string" ? v.trim() : v;
        }
      }
      patch.configEncrypted = this.encryption.encrypt(JSON.stringify(mergedExtra));
      if (mergedExtra.webhookUsername && mergedExtra.webhookPassword) {
        patch.webhookConnected = true;
      }
    }

    const combined = { ...(existing || {}), provider: normalizedProvider, environment, ...patch };
    const creds = this.router.decryptCredentials(combined);
    const hasCreds = hasRequiredCredentials(normalizedProvider, creds);

    // Paytm PG verifies webhooks/callbacks using checksum signed with the Merchant Key
    if (normalizedProvider === PAYMENT_PROVIDERS.PAYTM_PG && hasCreds) {
      patch.webhookConnected = true;
    }

    if (patch.isActive && !hasCreds) {
      throw new AppError(
        `Cannot activate ${normalizedProvider}: required credentials are missing.`,
        400,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }

    patch.healthStatus = !patch.isActive
      ? "DISABLED"
      : hasCreds
        ? "CONFIGURED"
        : "CONFIGURATION_ERROR";

    const saved = await this.repo.upsertProviderConfig(
      { applicationId, provider: normalizedProvider, environment },
      patch,
    );

    await this.#audit("PAYMENT_PROVIDER_CONFIGURED", {
      applicationId,
      provider: normalizedProvider,
      environment,
      priority: patch.priority,
    });
    return this.#safeProviderConfig(saved);
  }

  async updateProviderCertification({
    applicationId,
    provider,
    certificationStatus,
    notes = null,
    actorUserId = null,
  }) {
    const app = await this.repo.findApplicationById(applicationId);
    if (!app) throw new AppError("Application not found.", 404, "APPLICATION_NOT_FOUND");
    const normProvider = normalizeProviderName(provider);
    const cfg = await this.repo.findProviderConfig({
      applicationId,
      provider: normProvider,
      environment: app.environment,
    });
    if (!cfg) throw new AppError("Provider is not configured.", 404, "PROVIDER_NOT_FOUND");

    const allowed = ["CONFIGURED", "SANDBOX_VALIDATED", "BLOCKED", "LIVE_READY"];
    const nextStatus = String(certificationStatus || "").toUpperCase();
    if (!allowed.includes(nextStatus)) {
      throw new AppError(
        `Invalid certification status. Allowed: ${allowed.join(", ")}.`,
        400,
        "INVALID_CERTIFICATION_STATUS",
      );
    }

    const creds = this.router.decryptCredentials(cfg);
    if (
      ["SANDBOX_VALIDATED", "LIVE_READY"].includes(nextStatus) &&
      !hasRequiredCredentials(normProvider, creds)
    ) {
      throw new AppError(
        `Cannot certify ${normProvider}: required credentials are missing.`,
        400,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }

    if (nextStatus === "LIVE_READY") {
      const readiness = await this.getProductionReadiness(applicationId);
      if (readiness.status === "BLOCKED") {
        throw new AppError(
          "Cannot mark LIVE_READY until production readiness checks pass.",
          400,
          "LIVE_ACTIVATION_BLOCKED",
        );
      }
    }

    const updated = await this.repo.updateProviderConfigById(cfg.id, {
      certificationStatus: nextStatus,
      lastHealthCheckAt: new Date(),
    });

    await this.#audit("PROVIDER_CERTIFICATION_UPDATED", {
      actorUserId,
      merchantId: app.merchantId,
      applicationId,
      metadata: { provider: normProvider, certificationStatus: nextStatus, notes: notes || null },
    });

    return this.#safeProviderConfig(updated);
  }

  async testProviderConfiguration({ applicationId, provider, environment = null }) {
    const app = await this.repo.findApplicationById(applicationId);
    if (!app) throw new AppError("Application not found.", 404, "APPLICATION_NOT_FOUND");
    const normProvider = normalizeProviderName(provider);
    const targetEnv = environment
      ? String(environment).toUpperCase() === "LIVE"
        ? "LIVE"
        : "TEST"
      : app.environment;
    const cfg = await this.repo.findProviderConfig({
      applicationId,
      provider: normProvider,
      environment: targetEnv,
    });
    if (!cfg) {
      return {
        provider: normProvider,
        environment: targetEnv,
        healthStatus: "NOT_CONFIGURED",
        ok: false,
        message: `Provider is not configured for ${targetEnv} environment.`,
      };
    }
    const creds = this.router.decryptCredentials(cfg);
    const hasCreds = hasRequiredCredentials(normProvider, creds);
    if (!cfg.isActive) {
      if (this.repo.updateProviderConfigById) {
        await this.repo.updateProviderConfigById(cfg.id, {
          healthStatus: "DISABLED",
          lastHealthCheckAt: new Date(),
        });
      }
      return {
        provider: normProvider,
        environment: targetEnv,
        healthStatus: "DISABLED",
        ok: false,
        message: `Provider is currently disabled for ${targetEnv}.`,
        capabilities: getProviderDefaultCapabilities(normProvider),
      };
    }
    if (!hasCreds) {
      if (this.repo.updateProviderConfigById) {
        await this.repo.updateProviderConfigById(cfg.id, {
          healthStatus: "CONFIGURATION_ERROR",
          lastHealthCheckAt: new Date(),
        });
      }
      return {
        provider: normProvider,
        environment: targetEnv,
        healthStatus: "CONFIGURATION_ERROR",
        ok: false,
        message: `Required credentials are incomplete for ${targetEnv}.`,
        capabilities: getProviderDefaultCapabilities(normProvider),
      };
    }

    let ok = true;
    let healthStatus = "CONFIGURED";
    let message = `Required ${targetEnv} credentials are present and decrypted successfully.`;
    let latencyMs = null;
    let dynamicQrAvailable;

    if (normProvider === PAYMENT_PROVIDERS.RAZORPAY && typeof fetch === "function") {
      const startedAt = Date.now();
      try {
        const auth = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64");
        const res = await fetch("https://api.razorpay.com/v1/orders?count=1", {
          method: "GET",
          headers: { Authorization: `Basic ${auth}` },
          signal: AbortSignal.timeout(8000),
        });
        latencyMs = Date.now() - startedAt;
        if (res.ok) {
          healthStatus = "HEALTHY";
          ok = true;
          if (targetEnv === "LIVE") {
            try {
              const qrCheck = await fetch("https://api.razorpay.com/v1/payments/qr_codes?count=1", {
                method: "GET",
                headers: { Authorization: `Basic ${auth}` },
                signal: AbortSignal.timeout(5000),
              });
              dynamicQrAvailable = qrCheck.ok;
            } catch {
              // Keep existing QR flag on transient probe failure
            }
          } else {
            dynamicQrAvailable = false;
          }
          message = `Connected to Razorpay ${targetEnv} API successfully (${latencyMs} ms).${
            targetEnv === "LIVE" && dynamicQrAvailable !== undefined
              ? ` Dynamic QR: ${dynamicQrAvailable ? "Available" : "Unavailable"}.`
              : ""
          }`;
        } else if (res.status === 401 || res.status === 403) {
          healthStatus = "CONFIGURATION_ERROR";
          ok = false;
          message = `Razorpay rejected the ${targetEnv} API credentials (HTTP ${res.status}).`;
        } else {
          healthStatus = "DEGRADED";
          ok = false;
          message = `Razorpay ${targetEnv} API returned HTTP ${res.status}.`;
        }
      } catch (err) {
        latencyMs = Date.now() - startedAt;
        healthStatus = "DEGRADED";
        ok = false;
        message = `Could not reach Razorpay ${targetEnv} API (${err?.name === "TimeoutError" ? "timeout" : "network error"}).`;
      }
    }

    if (this.repo.updateProviderConfigById) {
      await this.repo.updateProviderConfigById(cfg.id, {
        healthStatus,
        lastHealthCheckAt: new Date(),
        ...(latencyMs !== null ? { lastLatencyMs: latencyMs } : {}),
        ...(dynamicQrAvailable !== undefined ? { dynamicQrAvailable } : {}),
      });
    }
    return {
      provider: normProvider,
      environment: targetEnv,
      healthStatus,
      ok,
      latencyMs,
      message,
      capabilities: getProviderDefaultCapabilities(normProvider),
    };
  }

  async listProviderConfigs(filter = {}) {
    const configs = await this.repo.listProviderConfigs(filter);
    return configs.map((c) => this.#safeProviderConfig(c));
  }

  async setProviderEnabledGlobally({ provider, isActive, actorUserId = null }) {
    const normalizedProvider = normalizeProviderName(provider);
    const nextActive = Boolean(isActive);
    const allConfigs = await this.repo.listProviderConfigs({ provider: normalizedProvider });

    if (allConfigs.length === 0) {
      throw new AppError(
        `No saved configurations found for ${normalizedProvider}.`,
        404,
        "PROVIDER_NOT_FOUND",
      );
    }

    let updatedCount = 0;
    let skippedCount = 0;
    const updated = [];

    for (const cfg of allConfigs) {
      if (nextActive) {
        const creds = this.router.decryptCredentials(cfg);
        if (!hasRequiredCredentials(normalizedProvider, creds)) {
          skippedCount += 1;
          continue;
        }
        const saved = await this.repo.updateProviderConfigById(cfg.id, {
          isActive: true,
          healthStatus: cfg.healthStatus === "HEALTHY" ? "HEALTHY" : "CONFIGURED",
        });
        updated.push(this.#safeProviderConfig(saved || { ...cfg, isActive: true }));
        updatedCount += 1;
      } else {
        const saved = await this.repo.updateProviderConfigById(cfg.id, {
          isActive: false,
          healthStatus: "DISABLED",
        });
        updated.push(this.#safeProviderConfig(saved || { ...cfg, isActive: false, healthStatus: "DISABLED" }));
        updatedCount += 1;
      }
    }

    if (nextActive && updatedCount === 0) {
      throw new AppError(
        `Cannot enable ${normalizedProvider}: required credentials are missing on all applications.`,
        400,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }

    await this.#audit("PAYMENT_PROVIDER_GLOBAL_TOGGLED", {
      actorUserId,
      metadata: {
        provider: normalizedProvider,
        isActive: nextActive,
        updatedCount,
        skippedCount,
      },
    });

    return {
      provider: normalizedProvider,
      isActive: nextActive,
      updatedCount,
      skippedCount,
      configs: updated,
    };
  }

  async deleteProviderConfig({ configId, actorUserId = null }) {
    const id = String(configId || "").trim();
    if (!id) {
      throw new AppError("Provider configuration ID is required.", 400, "INVALID_CONFIG_ID");
    }

    const existing = await this.repo.findProviderConfigById(id);
    if (!existing) {
      throw new AppError(
        "Provider configuration not found.",
        404,
        "PROVIDER_CONFIG_NOT_FOUND",
      );
    }

    await this.repo.deleteProviderConfigById(existing.id);

    await this.#audit("PAYMENT_PROVIDER_DELETED", {
      actorUserId,
      metadata: {
        configId: existing.id,
        applicationId: existing.applicationId,
        provider: existing.provider,
        environment: existing.environment,
      },
    });

    return {
      deleted: true,
      id: existing.id,
      applicationId: existing.applicationId,
      provider: existing.provider,
      environment: existing.environment,
    };
  }

  // ---- Unified Payment API ----
  async createPayment({ application, input, idempotencyKey = null }) {
    if (!application?.isActive) {
      throw new AppError("Payment application is disabled.", 403, "APPLICATION_DISABLED");
    }

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount < 1 || !validatePaymentAmountPrecision(input.amount)) {
      throw new AppError(
        "Amount must be a positive number with at most 2 decimal places.",
        400,
        "INVALID_AMOUNT",
      );
    }

    const minAmount = Number(application.minPaymentAmount ?? DEFAULT_PAYMENT_LIMITS.minPaymentAmount);
    const maxAmount = Number(application.maxPaymentAmount ?? DEFAULT_PAYMENT_LIMITS.maxPaymentAmount);
    if (amount < minAmount || amount > maxAmount) {
      throw new AppError(
        `Amount must be between ${minAmount} and ${maxAmount}.`,
        400,
        "PAYMENT_LIMIT_EXCEEDED",
      );
    }

    if (!validateMetadataPayload(input.metadata)) {
      throw new AppError(
        "Metadata exceeds allowed size (4KB) or nesting depth (4).",
        400,
        "INVALID_METADATA",
      );
    }

    const currency = String(input.currency || "INR").trim().toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(currency)) {
      throw new AppError(
        `Unsupported currency: ${currency}. Supported: ${SUPPORTED_CURRENCIES.join(", ")}.`,
        400,
        "INVALID_CURRENCY",
      );
    }

    const requestedMethod =
      normalizePaymentMethod(input.paymentMethod) || PAYMENT_METHODS.UPI;
    if (!Object.values(PAYMENT_METHODS).includes(requestedMethod)) {
      throw new AppError(
        `Unsupported payment method: ${requestedMethod}.`,
        400,
        "INVALID_PAYMENT_METHOD",
      );
    }

    const referenceId = input.referenceId ? String(input.referenceId).trim() : null;
    const normalizedIdemKey = idempotencyKey ? String(idempotencyKey).trim() : null;
    const payloadHash = computeIdempotencyPayloadHash({
      amount,
      currency,
      referenceId,
      paymentMethod: requestedMethod,
    });

    if (normalizedIdemKey && this.repo.findPaymentByIdempotencyKey) {
      const existingByIdem = await this.repo.findPaymentByIdempotencyKey(
        application.id,
        normalizedIdemKey,
      );
      if (existingByIdem) {
        if (
          existingByIdem.idempotencyPayloadHash &&
          existingByIdem.idempotencyPayloadHash !== payloadHash
        ) {
          throw new AppError(
            "Idempotency-Key was already used with a different payment payload.",
            409,
            "IDEMPOTENCY_KEY_CONFLICT",
          );
        }
        return {
          paymentId: existingByIdem.paymentId,
          paymentMethod: normalizePaymentMethod(existingByIdem.paymentMethod) || PAYMENT_METHODS.UPI,
          status: existingByIdem.status,
          amount: Number(existingByIdem.amount),
          currency: existingByIdem.currency,
          checkoutUrl: this.#buildCheckoutUrl(existingByIdem.paymentId, application.id, existingByIdem.environment || application.environment),
          duplicate: true,
        };
      }
    }

    if (this.repo.getDailyVolume) {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      const dailyTotal = await this.repo.getDailyVolume({
        applicationId: application.id,
        since: startOfDay,
      });
      const maxDaily = Number(
        application.maxDailyPaymentVolume ?? DEFAULT_PAYMENT_LIMITS.maxDailyPaymentVolume,
      );
      if (dailyTotal + amount > maxDaily) {
        throw new AppError(
          "Daily payment volume limit exceeded for this application.",
          400,
          "DAILY_PAYMENT_LIMIT_EXCEEDED",
        );
      }
    }
    if (referenceId) {
      const existingByRef = await this.repo.findPaymentByReference(application.id, referenceId);
      if (existingByRef) {
        if (
          [PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED, PAYMENT_STATUSES.REFUNDED].includes(
            existingByRef.status,
          )
        ) {
          throw new AppError(
            `Reference ID ${referenceId} has already been paid.`,
            409,
            "DUPLICATE_REFERENCE_ID",
          );
        }
        return {
          paymentId: existingByRef.paymentId,
          paymentMethod: normalizePaymentMethod(existingByRef.paymentMethod) || PAYMENT_METHODS.UPI,
          status: existingByRef.status,
          amount: Number(existingByRef.amount),
          currency: existingByRef.currency,
          checkoutUrl: this.#buildCheckoutUrl(existingByRef.paymentId, application.id, existingByRef.environment || application.environment),
          duplicate: true,
        };
      }
    }

    const allowedOrigins = Array.isArray(application.allowedOrigins) ? application.allowedOrigins : [];
    const successUrl = input.successUrl || application.defaultSuccessUrl || null;
    const failureUrl = input.failureUrl || application.defaultFailureUrl || null;

    if (
      successUrl &&
      !isValidRedirectUrl(successUrl, allowedOrigins, { environment: application.environment })
    ) {
      throw new AppError(
        "successUrl origin is not allowed for this payment application.",
        400,
        "INVALID_REDIRECT_URL",
      );
    }
    if (
      failureUrl &&
      !isValidRedirectUrl(failureUrl, allowedOrigins, { environment: application.environment })
    ) {
      throw new AppError(
        "failureUrl origin is not allowed for this payment application.",
        400,
        "INVALID_REDIRECT_URL",
      );
    }

    const merchant = await this.repo.findMerchantById(application.merchantId);
    if (merchant && merchant.status && merchant.status !== "ACTIVE") {
      throw new AppError("Merchant account is disabled.", 403, "MERCHANT_DISABLED");
    }

    const expectedEnv = String(application.environment || "").trim().toUpperCase();
    if (!["TEST", "LIVE"].includes(expectedEnv)) {
      throw new AppError(
        "Payment application environment is not configured.",
        400,
        "PAYMENT_ENVIRONMENT_NOT_CONFIGURED",
      );
    }

    const candidates = await this.router.getCandidateConfigs(application);
    if (!candidates.length) {
      throw new AppError(
        `No active ${expectedEnv} payment provider is configured for this application.`,
        400,
        "PROVIDER_DISABLED",
      );
    }

    const paymentId = generatePaymentId();
    const safeAmount = roundMoney(amount);

    // Attempt creation across priority-ordered candidates.
    // SAFE FALLBACK RULE: Only fall back when the failure is guaranteed to have
    // occurred BEFORE an order/payment was created (never on ambiguous timeouts).
    let chosenConfig = null;
    let providerOrder = null;
    const attemptLogs = [];

    for (let idx = 0; idx < candidates.length; idx += 1) {
      const candidate = candidates[idx];
      if (String(candidate.environment || "").trim().toUpperCase() !== expectedEnv) {
        logPaymentEvent(
          "payment.provider_environment_mismatch",
          {
            paymentId,
            applicationId: application.id,
            expectedEnvironment: expectedEnv,
            providerConfigId: candidate.id,
            providerEnvironment: candidate.environment,
          },
          "error",
        );
        throw new AppError(
          "Provider configuration environment does not match the payment environment.",
          409,
          "PROVIDER_ENVIRONMENT_MISMATCH",
        );
      }
      const attemptNumber = idx + 1;
      const startedAt = Date.now();
      const adapter = this.#getProviderInstance(candidate);

      logPaymentEvent("payment.provider_request_initiated", {
        paymentId,
        merchantId: application.merchantId,
        applicationId: application.id,
        provider: candidate.provider,
        attemptNumber,
        paymentMethod: requestedMethod,
        referenceId,
        amount: safeAmount,
        currency,
      });

      try {
        providerOrder = await adapter.createPayment({
          paymentId,
          amount: safeAmount,
          amountPaise: toMinorUnits(safeAmount),
          currency,
          referenceId,
          description: input.description || "",
          customer: input.customer || {},
          redirectUrl: successUrl || this.#buildCheckoutUrl(paymentId, application.id, expectedEnv),
          metadata: input.metadata || {},
        });
        const responseTimeMs = Date.now() - startedAt;
        chosenConfig = candidate;
        attemptLogs.push({
          provider: candidate.provider,
          attemptNumber,
          status: "INITIATED",
          providerOrderId: providerOrder.providerOrderId || null,
          providerReference: providerOrder.providerReference || null,
          responseTimeMs,
          completedAt: new Date(),
        });

        if (this.repo.updateProviderConfigById) {
          await this.repo.updateProviderConfigById(candidate.id, {
            lastLatencyMs: responseTimeMs,
            healthStatus: "HEALTHY",
            lastHealthCheckAt: new Date(),
          });
        }

        logPaymentEvent("payment.provider_response_received", {
          paymentId,
          merchantId: application.merchantId,
          applicationId: application.id,
          provider: candidate.provider,
          referenceId,
          providerOrderId: providerOrder.providerOrderId,
          responseTimeMs,
        });
        break;
      } catch (err) {
        const responseTimeMs = Date.now() - startedAt;
        const safeToFallback = isSafePreInitiationError(err);
        attemptLogs.push({
          provider: candidate.provider,
          attemptNumber,
          status: safeToFallback ? "FAILED_BEFORE_INITIATION" : "FAILED",
          responseTimeMs,
          failureCode: err.errorCode || "PROVIDER_ERROR",
          failureReason: err.message || "Provider failed during order creation.",
          completedAt: new Date(),
        });

        if (err.errorCode === "PROVIDER_AUTH_FAILED" || err.errorCode === "PROVIDER_CREDENTIALS_MISSING") {
          if (this.repo.updateProviderConfigById) {
            await this.repo.updateProviderConfigById(candidate.id, {
              healthStatus: "CONFIGURATION_ERROR",
              lastHealthCheckAt: new Date(),
            });
          }
        }

        logPaymentEvent(
          safeToFallback ? "payment.provider_fallback" : "payment.provider_attempt_failed",
          {
            paymentId,
            merchantId: application.merchantId,
            applicationId: application.id,
            provider: candidate.provider,
            attemptNumber,
            errorCode: err.errorCode,
            safeToFallback,
          },
          "warn",
        );

        if (!safeToFallback || idx === candidates.length - 1) {
          throw err;
        }
      }
    }

    const providerConfig = chosenConfig;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const payment = await this.repo.createPayment({
      paymentId,
      merchantId: application.merchantId,
      applicationId: application.id,
      environment: expectedEnv,
      referenceId,
      idempotencyKey: normalizedIdemKey,
      idempotencyPayloadHash: normalizedIdemKey ? payloadHash : null,
      description: input.description || null,
      amount: safeAmount,
      amountPaise: toMinorUnits(safeAmount),
      currency,
      status: PAYMENT_STATUSES.CREATED,
      paymentMethod: requestedMethod,
      provider: providerConfig.provider,
      selectedProvider: providerConfig.provider,
      providerOrderId: providerOrder.providerOrderId,
      providerReference: providerOrder.providerReference || null,
      customerName: input.customer?.name || null,
      customerEmail: input.customer?.email || null,
      customerPhone: input.customer?.phone || null,
      successUrl,
      failureUrl,
      refundedAmount: 0,
      metadata: input.metadata || null,
      expiresAt,
    });

    if (this.repo.createAttempt) {
      for (const att of attemptLogs) {
        await this.repo.createAttempt({
          paymentUuid: payment.id,
          paymentId: payment.paymentId,
          ...att,
        });
      }
    }

    await this.repo.createTransaction({
      paymentUuid: payment.id,
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      providerOrderId: payment.providerOrderId,
      eventType: "payment.created",
      status: PAYMENT_STATUSES.CREATED,
      amount: payment.amount,
      currency: payment.currency,
      rawPayload: { referenceId, providerOrderId: payment.providerOrderId },
    });

    logPaymentEvent("payment.created", {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      referenceId,
      amount: Number(payment.amount),
      currency: payment.currency,
    });

    return {
      paymentId: payment.paymentId,
      paymentMethod: normalizePaymentMethod(payment.paymentMethod) || PAYMENT_METHODS.UPI,
      status: payment.status,
      amount: Number(payment.amount),
      currency: payment.currency,
      checkoutUrl: this.#buildCheckoutUrl(payment.paymentId, payment.applicationId, payment.environment),
    };
  }

  async getPublicPayment(paymentId, applicationIdScope = null) {
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment || (applicationIdScope && payment.applicationId !== applicationIdScope)) {
      throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");
    }
    return this.#safePublicPayment(payment);
  }

  async getCheckoutDetails(paymentId) {
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");

    const [merchant, app, lockedProviderCfg] = await Promise.all([
      this.repo.findMerchantById(payment.merchantId),
      this.repo.findApplicationById(payment.applicationId),
      this.router
        .resolveLockedProvider(payment)
        .then((r) => r.config)
        .catch(() => null),
    ]);
    const providerConfig =
      lockedProviderCfg ||
      (await this.repo.findPrimaryProviderConfig(payment.applicationId));
    const providerName = normalizeProviderName(
      providerConfig?.provider || payment.selectedProvider || payment.provider,
    );
    const environment = String(
      payment.environment || providerConfig?.environment || "TEST",
    ).toUpperCase();
    const isRazorpayTestMode =
      providerName === PAYMENT_PROVIDERS.RAZORPAY && environment === "TEST";
    const provCaps = providerConfig?.capabilities || getProviderDefaultCapabilities(providerName);
    const realQrScanAvailable =
      !isRazorpayTestMode &&
      providerConfig?.dynamicQrEnabled !== false &&
      Boolean(provCaps.dynamicQr) &&
      providerConfig?.dynamicQrAvailable !== false;

    return {
      ...this.#safePublicPayment(payment),
      environment,
      merchant: {
        name: merchant?.displayName || merchant?.name || "Shaivik Pay Merchant",
        logoUrl: merchant?.logoUrl || null,
      },
      enabledMethods:
        providerConfig?.enabledMethods || app?.enabledMethods || ["UPI", "CARD", "NET_BANKING"],
      capabilities: {
        upiIntent: providerConfig?.upiIntentEnabled !== false && Boolean(provCaps.upiIntent),
        providerSupportsQr: Boolean(provCaps.dynamicQr),
        realQrScanAvailable,
        dynamicQr: realQrScanAvailable,
        dynamicQrAvailable: realQrScanAvailable,
        dynamicQrAvailableForRealScan: realQrScanAvailable,
        testSimulationAvailable: isRazorpayTestMode,
        qrFallbackMessage: isRazorpayTestMode
          ? "Real UPI QR scanning is unavailable in Razorpay Test Mode. Use the test payment options to verify the integration."
          : providerConfig?.dynamicQrAvailable === false || !provCaps.dynamicQr
            ? "Dynamic QR is unavailable for this account. Please pay using a UPI app."
            : null,
      },
      redirectUrls: {
        successUrl: payment.successUrl
          ? appendPaymentIdToUrl(payment.successUrl, payment.paymentId)
          : null,
        failureUrl: payment.failureUrl
          ? appendPaymentIdToUrl(payment.failureUrl, payment.paymentId)
          : null,
      },
    };
  }

  async createUpiIntent(paymentId, channelOrApp = UPI_CHANNELS.OTHER_UPI) {
    const normalizedChannel = normalizeUpiChannel(channelOrApp);
    if (!normalizedChannel || normalizedChannel === UPI_CHANNELS.UPI_QR) {
      throw new AppError(
        "Invalid UPI channel. Supported: GPAY, PHONEPE, PAYTM, BHIM, OTHER_UPI.",
        400,
        "INVALID_UPI_CHANNEL",
      );
    }

    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");

    const existingMethod = normalizePaymentMethod(payment.paymentMethod);
    if (existingMethod && existingMethod !== PAYMENT_METHODS.UPI) {
      throw new AppError(
        `UPI intent is only supported for UPI payments (current method: ${existingMethod}).`,
        400,
        "INVALID_PAYMENT_METHOD",
      );
    }

    if (
      payment.expiresAt &&
      new Date(payment.expiresAt).getTime() < Date.now() &&
      [PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.INITIATED].includes(payment.status)
    ) {
      await this.transitionPaymentStatus(payment, PAYMENT_STATUSES.EXPIRED, {
        eventType: "payment.expired",
        failureReason: "Payment session expired.",
      });
      throw new AppError("Payment session has expired.", 409, "PAYMENT_EXPIRED");
    }

    if (
      [
        PAYMENT_STATUSES.SUCCESS,
        PAYMENT_STATUSES.PARTIALLY_REFUNDED,
        PAYMENT_STATUSES.REFUNDED,
        PAYMENT_STATUSES.EXPIRED,
      ].includes(payment.status)
    ) {
      throw new AppError(
        `Payment is already ${payment.status}.`,
        409,
        "PAYMENT_NOT_PAYABLE",
      );
    }

    const [locked, merchant, application] = await Promise.all([
      this.router.resolveLockedProvider(payment),
      this.repo.findMerchantById(payment.merchantId),
      this.repo.findApplicationById(payment.applicationId),
    ]);
    const providerConfig = locked.config;
    const provider = locked.adapter;
    if (!application || !application.isActive) {
      throw new AppError("Payment application is disabled.", 403, "APPLICATION_DISABLED");
    }
    if (merchant && merchant.status && merchant.status !== "ACTIVE") {
      throw new AppError("Merchant account is disabled.", 403, "MERCHANT_DISABLED");
    }
    if (!providerConfig || !providerConfig.isActive) {
      throw new AppError("Payment provider is disabled.", 400, "PROVIDER_DISABLED");
    }

    const enabledMethods = Array.isArray(providerConfig.enabledMethods)
      ? providerConfig.enabledMethods
      : Array.isArray(application.enabledMethods)
        ? application.enabledMethods
        : ["UPI", "CARD", "NET_BANKING"];
    if (!enabledMethods.map((m) => normalizePaymentMethod(m) || m).includes(PAYMENT_METHODS.UPI)) {
      throw new AppError(
        "UPI payments are disabled for this application.",
        403,
        "UPI_DISABLED",
      );
    }
    if (providerConfig.upiIntentEnabled === false) {
      throw new AppError(
        "UPI Intent is disabled for this application.",
        403,
        "UPI_INTENT_DISABLED",
      );
    }

    logPaymentEvent("payment.upi_intent_requested", {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.selectedProvider || payment.provider,
      referenceId: payment.referenceId,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: normalizedChannel,
    });

    const context = {
      providerOrderId: payment.providerOrderId,
      providerReference: payment.providerReference || null,
      paymentSessionId: payment.providerReference || null,
      txnToken: payment.providerReference || null,
      redirectUrl: payment.successUrl || this.#buildCheckoutUrl(payment.paymentId, payment.applicationId, payment.environment),
      amount: Number(payment.amount),
      currency: payment.currency,
      merchantName: merchant?.displayName || merchant?.name || "Shaivik Pay",
      description: payment.description || `Payment ${payment.paymentId}`,
      customer: {
        name: payment.customerName,
        email: payment.customerEmail,
        phone: payment.customerPhone,
      },
    };
    const intent =
      typeof provider.createIntent === "function"
        ? await provider.createIntent(payment.paymentId, normalizedChannel, context)
        : await provider.createUpiIntent(payment.paymentId, normalizedChannel, context);

    if (canTransitionPaymentStatus(payment.status, PAYMENT_STATUSES.INITIATED)) {
      await this.repo.updatePaymentByPublicId(payment.paymentId, {
        status: PAYMENT_STATUSES.INITIATED,
        paymentMethod: PAYMENT_METHODS.UPI,
        paymentChannel: normalizedChannel,
        upiApp: normalizedChannel,
      });
    }

    await this.repo.createTransaction({
      paymentUuid: payment.id,
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      providerOrderId: payment.providerOrderId,
      eventType: "payment.upi_intent",
      status: PAYMENT_STATUSES.INITIATED,
      method: PAYMENT_METHODS.UPI,
      upiApp: normalizedChannel,
      amount: payment.amount,
      currency: payment.currency,
    });

    return {
      paymentId: payment.paymentId,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: normalizedChannel,
      app: normalizedChannel,
      status: PAYMENT_STATUSES.INITIATED,
      mode: intent.mode || null,
      checkoutConfig: intent.checkoutConfig,
      redirectUrl: intent.redirectUrl || null,
      intentUrl: intent.intentUrl || null,
      intentPayload: intent.intentPayload || null,
      preferredAppScheme: intent.preferredAppScheme,
      qrSupported: intent.qrSupported,
    };
  }

  async createUpiQr(paymentId) {
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");

    const existingMethod = normalizePaymentMethod(payment.paymentMethod);
    if (existingMethod && existingMethod !== PAYMENT_METHODS.UPI) {
      throw new AppError(
        `Dynamic UPI QR is only supported for UPI payments (current method: ${existingMethod}).`,
        400,
        "INVALID_PAYMENT_METHOD",
      );
    }

    if (
      payment.expiresAt &&
      new Date(payment.expiresAt).getTime() < Date.now() &&
      [PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.INITIATED].includes(payment.status)
    ) {
      await this.transitionPaymentStatus(payment, PAYMENT_STATUSES.EXPIRED, {
        eventType: "payment.expired",
        failureReason: "Payment session expired.",
      });
      throw new AppError("Payment session has expired.", 409, "PAYMENT_EXPIRED");
    }

    if (
      [
        PAYMENT_STATUSES.SUCCESS,
        PAYMENT_STATUSES.PARTIALLY_REFUNDED,
        PAYMENT_STATUSES.REFUNDED,
        PAYMENT_STATUSES.EXPIRED,
      ].includes(payment.status)
    ) {
      throw new AppError(`Payment is already ${payment.status}.`, 409, "PAYMENT_NOT_PAYABLE");
    }

    const [locked, merchant, application] = await Promise.all([
      this.router.resolveLockedProvider(payment),
      this.repo.findMerchantById(payment.merchantId),
      this.repo.findApplicationById(payment.applicationId),
    ]);
    const providerConfig = locked.config;
    const provider = locked.adapter;
    const providerName = normalizeProviderName(
      providerConfig?.provider || payment.selectedProvider || payment.provider,
    );
    const environment = String(
      payment.environment || providerConfig?.environment || "TEST",
    ).toUpperCase();
    if (providerName === PAYMENT_PROVIDERS.RAZORPAY && environment === "TEST") {
      throw new AppError(
        "Real UPI QR scanning is unavailable in Razorpay Test Mode. Use the test payment options to verify the integration.",
        400,
        "TEST_MODE_QR_UNAVAILABLE",
      );
    }
    if (!application || !application.isActive) {
      throw new AppError("Payment application is disabled.", 403, "APPLICATION_DISABLED");
    }
    if (merchant && merchant.status && merchant.status !== "ACTIVE") {
      throw new AppError("Merchant account is disabled.", 403, "MERCHANT_DISABLED");
    }
    if (!providerConfig || !providerConfig.isActive) {
      throw new AppError("Payment provider is disabled.", 400, "PROVIDER_DISABLED");
    }

    const enabledMethods = Array.isArray(providerConfig.enabledMethods)
      ? providerConfig.enabledMethods
      : Array.isArray(application.enabledMethods)
        ? application.enabledMethods
        : ["UPI", "CARD", "NET_BANKING"];
    if (!enabledMethods.map((m) => normalizePaymentMethod(m) || m).includes(PAYMENT_METHODS.UPI)) {
      throw new AppError("UPI payments are disabled for this application.", 403, "UPI_DISABLED");
    }
    if (providerConfig.dynamicQrEnabled === false) {
      throw new AppError("Dynamic UPI QR is disabled for this application.", 403, "UPI_QR_DISABLED");
    }

    if (typeof provider.createQr !== "function") {
      throw new AppError("Dynamic UPI QR is not supported by the configured processor.", 501, "UPI_QR_NOT_SUPPORTED");
    }

    let qr;
    try {
      qr = await provider.createQr(payment.paymentId, {
        providerOrderId: payment.providerOrderId,
        providerReference: payment.providerReference || null,
        paymentSessionId: payment.providerReference || null,
        referenceId: payment.referenceId,
        amount: Number(payment.amount),
        currency: payment.currency,
        merchantName: merchant?.displayName || merchant?.name || "Shaivik Pay",
        description: payment.description || `Payment ${payment.paymentId}`,
        customer: {
          name: payment.customerName || undefined,
          email: payment.customerEmail || undefined,
          phone: payment.customerPhone || undefined,
        },
      });
      if (
        this.repo.updateProviderConfigById &&
        providerConfig?.id &&
        providerConfig.dynamicQrAvailable === false
      ) {
        await this.repo.updateProviderConfigById(providerConfig.id, {
          dynamicQrAvailable: true,
        });
      }
    } catch (err) {
      const errCode = String(err?.errorCode || "").toUpperCase();
      const isTransient = ["PROVIDER_TIMEOUT", "PROVIDER_NETWORK_ERROR"].includes(errCode);
      if (
        !isTransient &&
        this.repo.updateProviderConfigById &&
        providerConfig?.id
      ) {
        await this.repo.updateProviderConfigById(providerConfig.id, {
          dynamicQrAvailable: false,
        });
      }
      throw err;
    }

    if (canTransitionPaymentStatus(payment.status, PAYMENT_STATUSES.INITIATED)) {
      await this.repo.updatePaymentByPublicId(payment.paymentId, {
        status: PAYMENT_STATUSES.INITIATED,
        paymentMethod: PAYMENT_METHODS.UPI,
        paymentChannel: UPI_CHANNELS.UPI_QR,
        upiApp: UPI_CHANNELS.UPI_QR,
        providerReference: qr.providerQrId || payment.providerReference || null,
      });
    }

    await this.repo.createTransaction({
      paymentUuid: payment.id,
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      providerOrderId: payment.providerOrderId,
      eventType: "payment.upi_qr_created",
      status: PAYMENT_STATUSES.INITIATED,
      method: PAYMENT_METHODS.UPI,
      upiApp: UPI_CHANNELS.UPI_QR,
      amount: payment.amount,
      currency: payment.currency,
    });

    logPaymentEvent("payment.upi_qr_created", {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: UPI_CHANNELS.UPI_QR,
    });

    return {
      paymentId: payment.paymentId,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: UPI_CHANNELS.UPI_QR,
      status: PAYMENT_STATUSES.INITIATED,
      qrImageUrl: qr.qrImageUrl || null,
      expiresAt: qr.expiresAt || null,
    };
  }

  async simulateTestPayment(paymentId, outcome = "SUCCESS") {
    if (
      process.env.NODE_ENV === "production" &&
      process.env.PAYMENT_ALLOW_TEST_SIMULATION !== "true"
    ) {
      throw new AppError(
        "Test payment simulation is disabled in production.",
        403,
        "TEST_SIMULATION_FORBIDDEN",
      );
    }
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");

    const providerName = normalizeProviderName(
      payment.selectedProvider || payment.provider,
    );
    const environment = String(payment.environment || "TEST").toUpperCase();
    const owningApp = this.repo.findApplicationById
      ? await this.repo.findApplicationById(payment.applicationId)
      : null;
    if (
      providerName !== PAYMENT_PROVIDERS.RAZORPAY ||
      environment !== "TEST" ||
      (owningApp && String(owningApp.environment || "").toUpperCase() === "LIVE")
    ) {
      throw new AppError(
        "Test payment simulation is strictly restricted to Razorpay TEST mode.",
        403,
        "TEST_SIMULATION_FORBIDDEN",
      );
    }

    if (
      [
        PAYMENT_STATUSES.SUCCESS,
        PAYMENT_STATUSES.PARTIALLY_REFUNDED,
        PAYMENT_STATUSES.REFUNDED,
        PAYMENT_STATUSES.EXPIRED,
      ].includes(payment.status)
    ) {
      throw new AppError(
        `Payment is already ${payment.status}.`,
        409,
        "PAYMENT_NOT_PAYABLE",
      );
    }

    const normalizedOutcome = String(outcome || "SUCCESS").toUpperCase();
    const isSuccess = normalizedOutcome === "SUCCESS";
    const targetStatus = isSuccess ? PAYMENT_STATUSES.SUCCESS : PAYMENT_STATUSES.FAILED;
    const testVpa = isSuccess ? "success@razorpay" : "failure@razorpay";

    if (canTransitionPaymentStatus(payment.status, targetStatus)) {
      await this.transitionPaymentStatus(payment, targetStatus, {
        eventType: isSuccess ? "payment.test_succeeded" : "payment.test_failed",
        providerPaymentId: `pay_test_${payment.paymentId.slice(-10)}`,
        paymentMethod: PAYMENT_METHODS.UPI,
        paymentChannel: UPI_CHANNELS.OTHER_UPI,
        failureReason: isSuccess
          ? null
          : "Simulated payment failure in Razorpay Test Mode (failure@razorpay).",
        rawPayload: { simulated: true, environment: "TEST", testVpa },
      });
    }

    await this.#audit("PAYMENT_TEST_SIMULATED", {
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      paymentId: payment.paymentId,
      metadata: { outcome: isSuccess ? "SUCCESS" : "FAILED", testVpa },
    });

    return this.getPaymentStatus(payment.paymentId);
  }

  async getPaymentStatus(paymentId) {
    let payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");

    // Authoritative auto-sync for pending Dynamic UPI QR payments (no manual button needed)
    if (
      [PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.INITIATED, PAYMENT_STATUSES.PROCESSING].includes(
        payment.status,
      ) &&
      typeof payment.providerReference === "string" &&
      payment.providerReference.startsWith("qr_")
    ) {
      const nowMs = Date.now();
      if (this._lastQrPollAt.size > 1000) {
        for (const [key, ts] of this._lastQrPollAt) {
          if (nowMs - ts > 5 * 60 * 1000) this._lastQrPollAt.delete(key);
        }
        if (this._lastQrPollAt.size > 2000) this._lastQrPollAt.clear();
      }
      const lastPolled = this._lastQrPollAt.get(payment.paymentId) || 0;
      if (nowMs - lastPolled >= 2500) {
        this._lastQrPollAt.set(payment.paymentId, nowMs);
        try {
          const { adapter } = await this.router.resolveLockedProvider(payment);
          if (typeof adapter.getQrPayments === "function") {
            const qrState = await adapter.getQrPayments(payment.providerReference);
            if (
              qrState &&
              qrState.status !== payment.status &&
              canTransitionPaymentStatus(payment.status, qrState.status)
            ) {
              payment = await this.transitionPaymentStatus(payment, qrState.status, {
                providerPaymentId: qrState.providerPaymentId,
                paymentMethod: qrState.method || PAYMENT_METHODS.UPI,
                paymentChannel: UPI_CHANNELS.UPI_QR,
                upiApp: UPI_CHANNELS.UPI_QR,
                failureReason: qrState.failureReason || null,
                rawPayload: qrState.raw || null,
              });
            }
          }
        } catch {
          // Non-blocking: return current DB status if provider poll fails transiently
        }
      }
    }

    return {
      paymentId: payment.paymentId,
      status: payment.status,
      amount: Number(payment.amount),
      currency: payment.currency,
      failureReason: payment.failureReason || null,
      redirectUrl:
        payment.status === PAYMENT_STATUSES.SUCCESS && payment.successUrl
          ? appendPaymentIdToUrl(payment.successUrl, payment.paymentId)
          : [PAYMENT_STATUSES.FAILED, PAYMENT_STATUSES.CANCELLED, PAYMENT_STATUSES.EXPIRED].includes(payment.status) &&
              payment.failureUrl
            ? appendPaymentIdToUrl(payment.failureUrl, payment.paymentId)
            : null,
    };
  }

  async confirmPayment(paymentId, verificationInput = {}) {
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");

    if (
      [
        PAYMENT_STATUSES.SUCCESS,
        PAYMENT_STATUSES.PARTIALLY_REFUNDED,
        PAYMENT_STATUSES.REFUNDED,
      ].includes(payment.status)
    ) {
      return this.getPaymentStatus(payment.paymentId);
    }

    if (verificationInput.cancelled) {
      if (![PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.INITIATED].includes(payment.status)) {
        throw new AppError(
          `Cannot cancel a payment currently in ${payment.status} state.`,
          409,
          "PAYMENT_CANCEL_NOT_ALLOWED",
        );
      }
      return this.transitionPaymentStatus(payment, PAYMENT_STATUSES.CANCELLED, {
        eventType: "payment.cancelled",
        failureReason: "Customer cancelled payment.",
      }).then(() => this.getPaymentStatus(payment.paymentId));
    }

    logPaymentEvent("payment.verification_started", {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      referenceId: payment.referenceId,
    });

    const { adapter: provider } = await this.router.resolveLockedProvider(payment);
    const result = await provider.verifyPayment({
      providerOrderId: payment.providerOrderId,
      providerPaymentId: verificationInput.providerPaymentId || verificationInput.razorpay_payment_id,
      signature: verificationInput.signature || verificationInput.razorpay_signature,
      expectedAmount: Number(payment.amount),
      expectedCurrency: payment.currency,
    });

    if (canTransitionPaymentStatus(payment.status, result.status)) {
      await this.transitionPaymentStatus(payment, result.status, {
        eventType: `payment.${result.status.toLowerCase()}`,
        providerPaymentId: result.providerPaymentId,
        paymentMethod: result.method || payment.paymentMethod,
        paymentChannel: result.paymentChannel || payment.paymentChannel,
        upiApp: result.upiApp || payment.upiApp,
        failureReason: result.failureReason || null,
        rawPayload: result.raw || null,
      });
    }

    logPaymentEvent("payment.verification_completed", {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      referenceId: payment.referenceId,
      status: result.status,
    });

    return this.getPaymentStatus(payment.paymentId);
  }

  async transitionPaymentStatus(payment, nextStatus, details = {}) {
    assertValidPaymentTransition(payment.status, nextStatus);
    const normalizedMethod = details.paymentMethod
      ? normalizePaymentMethod(details.paymentMethod)
      : undefined;
    const normalizedChannel = details.paymentChannel
      ? normalizeUpiChannel(details.paymentChannel)
      : details.upiApp
        ? normalizeUpiChannel(details.upiApp)
        : undefined;
    const patch = {
      status: nextStatus,
      ...(details.providerPaymentId ? { providerPaymentId: details.providerPaymentId } : {}),
      ...(details.providerReference ? { providerReference: details.providerReference } : {}),
      ...(normalizedMethod ? { paymentMethod: normalizedMethod } : {}),
      ...(normalizedChannel ? { paymentChannel: normalizedChannel, upiApp: normalizedChannel } : {}),
      ...(details.failureReason !== undefined ? { failureReason: details.failureReason } : {}),
      ...(nextStatus === PAYMENT_STATUSES.SUCCESS && !payment.paidAt ? { paidAt: new Date() } : {}),
      ...(details.refundedAmount !== undefined ? { refundedAmount: details.refundedAmount } : {}),
    };

    const updated = await this.repo.updatePaymentByPublicId(payment.paymentId, patch);

    await this.repo.createTransaction({
      paymentUuid: payment.id,
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      providerOrderId: payment.providerOrderId,
      providerPaymentId: details.providerPaymentId || payment.providerPaymentId,
      eventType: details.eventType || `payment.${nextStatus.toLowerCase()}`,
      status: nextStatus,
      method: normalizedMethod || payment.paymentMethod,
      upiApp: normalizedChannel || payment.paymentChannel || payment.upiApp,
      amount: payment.amount,
      currency: payment.currency,
      failureReason: details.failureReason || null,
      rawPayload: details.rawPayload || null,
    });

    if (nextStatus === PAYMENT_STATUSES.SUCCESS && typeof this.onPaymentSuccess === "function") {
      try {
        await this.onPaymentSuccess(updated);
      } catch (err) {
        logPaymentEvent(
          "payment.success_hook_failed",
          { paymentId: updated.paymentId, error: err?.message || "hook failed" },
          "warn",
        );
      }
    }

    const eventName = PAYMENT_STATUS_TO_WEBHOOK_EVENT[nextStatus];
    if (eventName && payment.status !== nextStatus) {
      await this.dispatchClientWebhook(updated, eventName);
    }

    return updated;
  }

  // ---- Incoming Provider Webhooks (Idempotent) ----
  async handleProviderWebhook({ provider, rawBody, signature, timestamp = "" }) {
    const normalizedProvider = normalizeProviderName(provider || PAYMENT_PROVIDERS.RAZORPAY);
    logPaymentEvent("webhook.received", { provider: normalizedProvider });

    const candidateConfigs = [];
    if (normalizedProvider === PAYMENT_PROVIDERS.RAZORPAY && process.env.RAZORPAY_WEBHOOK_SECRET) {
      candidateConfigs.push({
        provider: normalizedProvider,
        credentials: { webhookSecret: String(process.env.RAZORPAY_WEBHOOK_SECRET).trim() },
        isGlobalEnvSecret: true,
      });
    }
    const providerConfigs = await this.repo.listProviderConfigs({ provider: normalizedProvider });
    for (const cfg of providerConfigs) {
      const creds = this.router.decryptCredentials(cfg);
      candidateConfigs.push({
        provider: normalizedProvider,
        credentials: creds,
        applicationId: cfg.applicationId,
        environment: cfg.environment || "TEST",
        isGlobalEnvSecret: false,
      });
      // Allow unexpired previous webhook secret during rotation grace window
      if (
        cfg.previousWebhookSecretEncrypted &&
        cfg.previousWebhookSecretExpiresAt &&
        new Date(cfg.previousWebhookSecretExpiresAt).getTime() > Date.now()
      ) {
        try {
          const prevSecret = this.encryption.decrypt(cfg.previousWebhookSecretEncrypted);
          if (prevSecret) {
            candidateConfigs.push({
              provider: normalizedProvider,
              credentials: { ...creds, webhookSecret: prevSecret },
              applicationId: cfg.applicationId,
              environment: cfg.environment || "TEST",
              isGlobalEnvSecret: false,
            });
          }
        } catch {
          // Ignore unreadable expired/corrupted previous secret
        }
      }
    }

    let event = null;
    let lastError = null;
    const matchedApplicationIds = new Set();
    const matchedEnvironments = new Set();
    let matchedViaEnvSecret = false;
    for (const candidate of candidateConfigs.length ? candidateConfigs : [{ provider: normalizedProvider, credentials: {} }]) {
      const providerInstance = this.providerFactory.create(candidate);
      try {
        const verified = await providerInstance.verifyWebhook(rawBody, signature, timestamp);
        if (!event) event = verified;
        if (candidate.isGlobalEnvSecret) {
          matchedViaEnvSecret = true;
        } else if (candidate.applicationId) {
          matchedApplicationIds.add(candidate.applicationId);
          matchedEnvironments.add(String(candidate.environment || "TEST").toUpperCase());
        }
      } catch (err) {
        lastError = err;
        if (
          err.errorCode !== "INVALID_WEBHOOK_SIGNATURE" &&
          err.errorCode !== "PROVIDER_WEBHOOK_SECRET_MISSING"
        ) {
          break;
        }
      }
    }

    if (!event) {
      this.securityAlerts.record("invalid_webhook_signature", {
        provider: normalizedProvider,
        errorCode: lastError?.errorCode,
      });
      logPaymentEvent(
        "webhook.invalid_rejected",
        { provider: normalizedProvider, errorCode: lastError?.errorCode },
        "warn",
      );
      throw lastError || new AppError("Invalid webhook signature.", 401, "INVALID_WEBHOOK_SIGNATURE");
    }

    const assertWebhookTenantMatch = (targetPayment) => {
      if (!targetPayment || matchedViaEnvSecret) return;
      const paymentEnv = String(targetPayment.environment || "TEST").toUpperCase();
      if (
        !matchedApplicationIds.has(targetPayment.applicationId) ||
        (matchedEnvironments.size > 0 && !matchedEnvironments.has(paymentEnv))
      ) {
        this.securityAlerts.record("invalid_webhook_signature", {
          provider: normalizedProvider,
          reason: "cross_tenant_or_env_mismatch",
          paymentId: targetPayment.paymentId,
        });
        logPaymentEvent(
          "webhook.tenant_mismatch_rejected",
          {
            provider: normalizedProvider,
            paymentId: targetPayment.paymentId,
            applicationId: targetPayment.applicationId,
            paymentEnv,
          },
          "warn",
        );
        throw new AppError(
          "Webhook signature does not match the target payment application or environment.",
          403,
          "WEBHOOK_TENANT_MISMATCH",
        );
      }
    };

    const existingEvent = await this.repo.findWebhookEvent(normalizedProvider, event.eventId);
    if (existingEvent) {
      this.securityAlerts.record("webhook_replay", {
        provider: normalizedProvider,
        providerEventId: event.eventId,
      });
      logPaymentEvent("webhook.duplicate_ignored", {
        provider: normalizedProvider,
        eventId: event.eventId,
        eventType: event.eventType,
      });
      return { status: "duplicate", eventId: event.eventId, eventType: event.eventType };
    }

    const storedEvent = await this.repo.createWebhookEvent({
      provider: normalizedProvider,
      eventId: event.eventId,
      eventType: event.eventType,
      signatureValid: true,
      processed: false,
      processingStatus: "PROCESSING",
      processingAttempts: 1,
      payload: event.raw,
    });

    const payment = event.providerOrderId
      ? await this.repo.findPaymentByProviderOrderId(event.providerOrderId)
      : null;

    if (payment) {
      assertWebhookTenantMatch(payment);
    }

    // Handle refund events accurately (do not blindly mark partial refund as REFUNDED)
    if (event.eventType === "refund.created" || event.eventType === "refund.processed") {
      const refundTargetPayment =
        payment ||
        (event.providerPaymentId
          ? (await this.repo.listPayments({ limit: 200 })).items.find(
              (p) => p.providerPaymentId === event.providerPaymentId,
            )
          : null);

      if (refundTargetPayment) {
        assertWebhookTenantMatch(refundTargetPayment);
      }

      if (!refundTargetPayment) {
        await this.repo.updateWebhookEvent(storedEvent.id, {
          processed: true,
          processingResult: "unknown_refund_payment",
          processedAt: new Date(),
        });
        return { status: "ignored", eventId: event.eventId, reason: "unknown_order" };
      }

      const refundStatus =
        event.eventType === "refund.processed"
          ? REFUND_STATUSES.SUCCESS
          : REFUND_STATUSES.PROCESSING;

      let refundRecord = event.providerRefundId
        ? await this.repo.findRefundByProviderRefundId?.(event.providerRefundId)
        : null;

      if (refundRecord) {
        await this.repo.updateRefund(refundRecord.id, {
          status: refundStatus,
          rawResponse: event.raw,
        });
      } else if (event.amount && event.amount > 0) {
        refundRecord = await this.repo.createRefund({
          refundId: generateRefundId(),
          paymentUuid: refundTargetPayment.id,
          paymentId: refundTargetPayment.paymentId,
          merchantId: refundTargetPayment.merchantId,
          applicationId: refundTargetPayment.applicationId,
          provider: normalizedProvider,
          providerRefundId: event.providerRefundId || null,
          amount: roundMoney(event.amount),
          currency: event.currency || refundTargetPayment.currency,
          status: refundStatus,
          reason: "Synced from provider webhook",
          requestedBy: "provider_webhook",
          rawResponse: event.raw,
        });
      }

      if (refundStatus === REFUND_STATUSES.SUCCESS) {
        const allRefunds = await this.repo.listRefunds({ paymentId: refundTargetPayment.paymentId });
        const totalRefunded = roundMoney(
          allRefunds
            .filter((r) => r.status === REFUND_STATUSES.SUCCESS)
            .reduce((sum, r) => sum + Number(r.amount || 0), 0),
        );
        const nextStatus =
          totalRefunded >= Number(refundTargetPayment.amount)
            ? PAYMENT_STATUSES.REFUNDED
            : totalRefunded > 0
              ? PAYMENT_STATUSES.PARTIALLY_REFUNDED
              : refundTargetPayment.status;

        let updatedPayment = refundTargetPayment;
        if (canTransitionPaymentStatus(refundTargetPayment.status, nextStatus) && nextStatus !== refundTargetPayment.status) {
          updatedPayment = await this.transitionPaymentStatus(refundTargetPayment, nextStatus, {
            eventType: event.eventType,
            refundedAmount: totalRefunded,
            rawPayload: event.raw,
          });
        }
        if (
          nextStatus === PAYMENT_STATUSES.REFUNDED &&
          !updatedPayment?.metadata?.subscriptionRevoked &&
          typeof this.onPaymentRefunded === "function"
        ) {
          try {
            await this.onPaymentRefunded(updatedPayment, {
              nextStatus,
              source: "webhook",
              cancelSubscription: true,
            });
          } catch (err) {
            logPaymentEvent(
              "payment.refund_hook_failed",
              { paymentId: updatedPayment.paymentId, error: err?.message || "hook failed" },
              "warn",
            );
          }
        }
      }

      await this.repo.updateWebhookEvent(storedEvent.id, {
        processed: true,
        processingResult: "processed_refund",
        paymentId: refundTargetPayment.paymentId,
        processedAt: new Date(),
      });
      return {
        status: "processed",
        eventId: event.eventId,
        paymentId: refundTargetPayment.paymentId,
        eventType: event.eventType,
      };
    }

    if (!payment || !event.shaivikStatus) {
      await this.repo.updateWebhookEvent(storedEvent.id, {
        processed: true,
        processingResult: payment ? "ignored_event_type" : "unknown_order",
        paymentId: payment?.paymentId || null,
        processedAt: new Date(),
      });
      return {
        status: "ignored",
        eventId: event.eventId,
        reason: payment ? "ignored_event_type" : "unknown_order",
      };
    }

    // Validate amount & currency when present
    if (
      event.amount !== undefined &&
      roundMoney(event.amount) !== roundMoney(payment.amount)
    ) {
      this.securityAlerts.record("amount_mismatch", {
        paymentId: payment.paymentId,
        applicationId: payment.applicationId,
        provider: normalizedProvider,
      });
      await this.repo.updateWebhookEvent(storedEvent.id, {
        processed: false,
        processingResult: "amount_mismatch",
        paymentId: payment.paymentId,
        errorMessage: `Expected ${payment.amount}, received ${event.amount}`,
      });
      throw new AppError("Webhook payment amount mismatch.", 400, "WEBHOOK_PAYMENT_MISMATCH");
    }

    if (canTransitionPaymentStatus(payment.status, event.shaivikStatus)) {
      if (payment.status !== event.shaivikStatus) {
        await this.transitionPaymentStatus(payment, event.shaivikStatus, {
          eventType: event.eventType,
          providerPaymentId: event.providerPaymentId,
          paymentMethod: event.method,
          paymentChannel: event.paymentChannel,
          failureReason: event.failureReason || null,
          rawPayload: event.raw,
        });
      }
      await this.repo.updateWebhookEvent(storedEvent.id, {
        processed: true,
        processingStatus: "PROCESSED",
        processingResult: "processed",
        paymentId: payment.paymentId,
        processedAt: new Date(),
      });
    } else {
      logPaymentEvent(
        "webhook.out_of_order_ignored",
        {
          paymentId: payment.paymentId,
          provider: normalizedProvider,
          currentStatus: payment.status,
          incomingStatus: event.shaivikStatus,
          eventId: event.eventId,
        },
        "warn",
      );
      await this.repo.updateWebhookEvent(storedEvent.id, {
        processed: true,
        processingResult: "ignored_invalid_transition",
        paymentId: payment.paymentId,
        processedAt: new Date(),
      });
    }

    return {
      status: "processed",
      eventId: event.eventId,
      paymentId: payment.paymentId,
      paymentStatus: event.shaivikStatus,
    };
  }

  // ---- Outgoing Client Webhooks ----
  async dispatchClientWebhook(payment, eventName) {
    const app = await this.repo.findApplicationById(payment.applicationId);
    if (!app?.clientWebhookUrl) return null;

    const payload = {
      event: eventName,
      paymentId: payment.paymentId,
      referenceId: payment.referenceId || null,
      amount: Number(payment.amount),
      currency: payment.currency,
      paymentMethod: normalizePaymentMethod(payment.paymentMethod) || null,
      paymentChannel:
        payment.paymentChannel || normalizeUpiChannel(payment.upiApp) || null,
      status: payment.status,
      timestamp: new Date().toISOString(),
    };

    const record = await this.repo.createClientWebhook({
      paymentUuid: payment.id,
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      targetUrl: app.clientWebhookUrl,
      eventName,
      payload,
      status: WEBHOOK_DELIVERY_STATUSES.PENDING,
      attempts: 0,
      maxAttempts: MAX_CLIENT_WEBHOOK_ATTEMPTS,
    });

    return this.attemptClientWebhookDelivery(record, app);
  }

  #computeNextRetryAt(attemptNumber, maxAttempts) {
    if (attemptNumber >= maxAttempts) return null;
    const delayMinutes =
      WEBHOOK_BACKOFF_MINUTES[attemptNumber - 1] ??
      WEBHOOK_BACKOFF_MINUTES[WEBHOOK_BACKOFF_MINUTES.length - 1];
    return new Date(Date.now() + delayMinutes * 60 * 1000);
  }

  async attemptClientWebhookDelivery(record, app = null) {
    const maxAttempts = record.maxAttempts || MAX_CLIENT_WEBHOOK_ATTEMPTS;
    if (record.attempts >= maxAttempts) {
      return this.repo.updateClientWebhook(record.id, {
        status: WEBHOOK_DELIVERY_STATUSES.FAILED,
        lastError: "Max retry attempts reached.",
        nextRetryAt: null,
      });
    }

    const resolvedApp = app || (await this.repo.findApplicationById(record.applicationId));
    const webhookSecret = resolvedApp?.webhookSecretEncrypted
      ? this.encryption.decrypt(resolvedApp.webhookSecretEncrypted)
      : "";

    const bodyString = JSON.stringify(record.payload);
    const timestamp = new Date().toISOString();
    const deliveryId = generateDeliveryId();
    const signature = webhookSecret
      ? signShaivikWebhook(webhookSecret, timestamp, bodyString)
      : "";

    const nextAttempt = record.attempts + 1;
    const attemptedAt = new Date();
    if (
      !isValidWebhookTargetUrl(record.targetUrl, {
        environment: resolvedApp?.environment || "LIVE",
      })
    ) {
      return this.repo.updateClientWebhook(record.id, {
        attempts: nextAttempt,
        lastAttemptAt: attemptedAt,
        status: WEBHOOK_DELIVERY_STATUSES.FAILED,
        lastError: "Webhook target URL blocked by SSRF policy.",
        nextRetryAt: null,
      });
    }
    try {
      let response;
      const reqHeaders = {
        "Content-Type": "application/json",
        "X-Shaivik-Event": record.eventName,
        "X-Shaivik-Delivery": deliveryId,
        "X-Shaivik-Timestamp": timestamp,
        "X-Shaivik-Signature": signature,
      };
      const allowLocalTest =
        String(resolvedApp?.environment || "LIVE").toUpperCase() !== "LIVE" &&
        process.env.ALLOW_LOCAL_WEBHOOKS_IN_TEST === "true";
      if (this.httpFetch === globalThis.fetch && !allowLocalTest) {
        // Pin DNS resolution and block private/reserved/metadata IPs at socket connect time
        const resolvedTarget = await resolveSafeHttpTarget(record.targetUrl);
        response = await safeHttpRequest(
          record.targetUrl,
          {
            method: "POST",
            headers: reqHeaders,
            body: bodyString,
            signal: AbortSignal.timeout(5000),
          },
          { resolvedTarget, maxResponseBytes: 64 * 1024 },
        );
      } else {
        response = await this.httpFetch(record.targetUrl, {
          method: "POST",
          redirect: "error",
          headers: reqHeaders,
          body: bodyString,
          signal: AbortSignal.timeout(5000),
        });
      }

      const ok = response.status >= 200 && response.status < 300;
      const isPermanentConfigError = NON_RETRYABLE_HTTP_STATUSES.has(response.status);
      const nextRetryAt =
        !ok && !isPermanentConfigError
          ? this.#computeNextRetryAt(nextAttempt, maxAttempts)
          : null;

      logPaymentEvent(
        ok ? "client_webhook.sent" : "client_webhook.failed",
        {
          paymentId: record.paymentId,
          merchantId: record.merchantId,
          applicationId: record.applicationId,
          eventName: record.eventName,
          attempt: nextAttempt,
          statusCode: response.status,
        },
        ok ? "info" : "warn",
      );

      return this.repo.updateClientWebhook(record.id, {
        attempts: nextAttempt,
        lastAttemptAt: attemptedAt,
        lastResponseCode: response.status,
        status: ok ? WEBHOOK_DELIVERY_STATUSES.DELIVERED : WEBHOOK_DELIVERY_STATUSES.FAILED,
        lastError: ok
          ? null
          : isPermanentConfigError
            ? `Permanent HTTP ${response.status} error (auto-retry stopped)`
            : `HTTP ${response.status}`,
        deliveredAt: ok ? attemptedAt : null,
        nextRetryAt,
      });
    } catch (err) {
      logPaymentEvent(
        "client_webhook.failed",
        {
          paymentId: record.paymentId,
          merchantId: record.merchantId,
          applicationId: record.applicationId,
          eventName: record.eventName,
          attempt: nextAttempt,
          error: err?.message || "Webhook delivery failed.",
        },
        "warn",
      );
      return this.repo.updateClientWebhook(record.id, {
        attempts: nextAttempt,
        lastAttemptAt: attemptedAt,
        status: WEBHOOK_DELIVERY_STATUSES.FAILED,
        lastError: err?.message || "Webhook delivery failed.",
        nextRetryAt: this.#computeNextRetryAt(nextAttempt, maxAttempts),
      });
    }
  }

  async retryDueClientWebhooks(limit = 50) {
    if (!this.repo.listDueClientWebhooks) return { processed: 0, delivered: 0, failed: 0 };
    const due = await this.repo.listDueClientWebhooks(limit);
    let delivered = 0;
    let failed = 0;
    for (const record of due) {
      logPaymentEvent("client_webhook.retried", {
        paymentId: record.paymentId,
        merchantId: record.merchantId,
        applicationId: record.applicationId,
        deliveryId: record.id,
        attempt: record.attempts + 1,
      });
      const updated = await this.attemptClientWebhookDelivery(record);
      if (updated?.status === WEBHOOK_DELIVERY_STATUSES.DELIVERED) delivered += 1;
      else failed += 1;
    }
    return { processed: due.length, delivered, failed };
  }

  async retryClientWebhook(deliveryId) {
    const record = await this.repo.findClientWebhookById(deliveryId);
    if (!record) throw new AppError("Webhook delivery not found.", 404, "WEBHOOK_NOT_FOUND");
    if (record.attempts >= (record.maxAttempts || MAX_CLIENT_WEBHOOK_ATTEMPTS)) {
      throw new AppError(
        "Maximum webhook retry attempts reached.",
        409,
        "MAX_WEBHOOK_RETRIES_REACHED",
      );
    }
    return this.attemptClientWebhookDelivery(record);
  }

  // ---- Refunds ----
  async #withInMemoryRefundLock(paymentId, fn) {
    const prev = this._refundLocks.get(paymentId) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    this._refundLocks.set(paymentId, prev.then(() => gate));
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this._refundLocks.get(paymentId) === gate) {
        this._refundLocks.delete(paymentId);
      }
    }
  }

  async createRefund({
    paymentId,
    amount,
    reason,
    idempotencyKey = null,
    requestedBy = "api",
    applicationIdScope = null,
    cancelSubscription = undefined,
  }) {
    const trimmedIdemKey = idempotencyKey ? String(idempotencyKey).trim() : null;
    const hasExplicitAmount =
      amount !== undefined && amount !== null && String(amount).trim() !== "";
    const reservedRefundId = generateRefundId();

    let payment;
    let refund;
    let totalAmount;
    let alreadyRefunded;
    let refundAmount;
    let releaseFallbackLock = null;

    if (typeof this.repo.reserveRefundAtomically === "function") {
      const reservation = await this.repo.reserveRefundAtomically({
        paymentId,
        applicationIdScope,
        amount: hasExplicitAmount ? amount : null,
        hasExplicitAmount,
        refundId: reservedRefundId,
        reason: reason || null,
        requestedBy,
        idempotencyKey: trimmedIdemKey,
        validStatuses: [PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED],
      });
      if (reservation.duplicate) {
        return { ...reservation.refund, duplicate: true };
      }
      if (reservation.error === "PAYMENT_NOT_FOUND") {
        throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");
      }
      if (reservation.error === "PAYMENT_NOT_REFUNDABLE") {
        throw new AppError(
          `Cannot refund a payment with status ${reservation.status}.`,
          409,
          "PAYMENT_NOT_REFUNDABLE",
        );
      }
      if (reservation.error === "INVALID_REFUND_AMOUNT") {
        throw new AppError(
          `Refund amount must be between 0.01 and ${Number(reservation.remaining || 0).toFixed(2)}.`,
          400,
          "INVALID_REFUND_AMOUNT",
        );
      }
      ({ payment, refund, totalAmount, alreadyRefunded, refundAmount } = reservation);
    } else {
      // Fallback mutex queue for in-memory repositories without SQL transactions
      let resolveLock;
      const prevLock = this._refundLocks.get(paymentId) || Promise.resolve();
      const currentLock = new Promise((resolve) => { resolveLock = resolve; });
      this._refundLocks.set(paymentId, prevLock.then(() => currentLock));
      await prevLock;
      releaseFallbackLock = () => {
        resolveLock();
        if (this._refundLocks.get(paymentId) === currentLock) {
          this._refundLocks.delete(paymentId);
        }
      };
      try {
        payment = await this.repo.findPaymentByPublicId(paymentId);
        if (!payment || (applicationIdScope && payment.applicationId !== applicationIdScope)) {
          throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");
        }
        if (trimmedIdemKey && this.repo.findRefundByIdempotencyKey) {
          const existingRefund = await this.repo.findRefundByIdempotencyKey(
            payment.paymentId,
            trimmedIdemKey,
          );
          if (existingRefund) {
            releaseFallbackLock();
            releaseFallbackLock = null;
            return { ...existingRefund, duplicate: true };
          }
        }
        if (
          ![PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED].includes(payment.status)
        ) {
          throw new AppError(
            `Cannot refund a payment with status ${payment.status}.`,
            409,
            "PAYMENT_NOT_REFUNDABLE",
          );
        }
        const existingRefunds = await this.repo.listRefunds({ paymentId: payment.paymentId });
        const reservedOrSucceeded = roundMoney(
          existingRefunds
            .filter((r) => String(r.status || "").toUpperCase() !== REFUND_STATUSES.FAILED)
            .reduce((sum, r) => sum + Number(r.amount || 0), 0),
        );
        alreadyRefunded = roundMoney(payment.refundedAmount || 0);
        const effectiveRefunded = Math.max(reservedOrSucceeded, alreadyRefunded);
        totalAmount = roundMoney(payment.amount);
        const remaining = roundMoney(totalAmount - effectiveRefunded);
        refundAmount = hasExplicitAmount ? roundMoney(amount) : remaining;
        if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > remaining) {
          throw new AppError(
            `Refund amount must be between 0.01 and ${remaining.toFixed(2)}.`,
            400,
            "INVALID_REFUND_AMOUNT",
          );
        }
        refund = await this.repo.createRefund({
          refundId: reservedRefundId,
          paymentUuid: payment.id,
          paymentId: payment.paymentId,
          merchantId: payment.merchantId,
          applicationId: payment.applicationId,
          provider: payment.provider,
          providerRefundId: null,
          amount: refundAmount,
          currency: payment.currency,
          status: REFUND_STATUSES.PROCESSING,
          reason: reason || null,
          requestedBy,
          idempotencyKey: trimmedIdemKey,
          rawResponse: null,
        });
      } catch (err) {
        if (releaseFallbackLock) {
          releaseFallbackLock();
          releaseFallbackLock = null;
        }
        throw err;
      }
      // Reservation is persisted; release lock before network call so non-conflicting ops proceed
      releaseFallbackLock();
      releaseFallbackLock = null;
    }

    // Refund MUST always route to the exact processor locked to the original payment
    let providerRefund;
    try {
      const { config: providerConfig, adapter: provider } =
        await this.router.resolveLockedProvider(payment);
      if (providerConfig.refundsEnabled === false) {
        throw new AppError("Refunds are disabled for this provider.", 403, "REFUNDS_DISABLED");
      }

      logPaymentEvent("refund.initiated", {
        paymentId: payment.paymentId,
        merchantId: payment.merchantId,
        applicationId: payment.applicationId,
        provider: payment.selectedProvider || payment.provider,
        referenceId: payment.referenceId,
        amount: refundAmount,
      });

      providerRefund = await provider.refund({
        providerOrderId: payment.providerOrderId,
        providerPaymentId: payment.providerPaymentId,
        amount: refundAmount,
        currency: payment.currency,
        reason: reason || "Customer requested refund",
      });
    } catch (err) {
      if (this.repo.updateRefund && refund?.id) {
        await this.repo.updateRefund(refund.id, {
          status: REFUND_STATUSES.FAILED,
          rawResponse: { error: err?.errorCode || err?.code || "PROVIDER_REFUND_FAILED" },
        });
      }
      logPaymentEvent(
        "refund.failed",
        {
          paymentId: payment.paymentId,
          merchantId: payment.merchantId,
          applicationId: payment.applicationId,
          provider: payment.selectedProvider || payment.provider,
          amount: refundAmount,
          error: err?.message || "Provider refund failed",
        },
        "warn",
      );
      await this.#audit(PAYMENT_AUDIT_ACTIONS.REFUND_FAILED, {
        actorUserId: requestedBy,
        merchantId: payment.merchantId,
        applicationId: payment.applicationId,
        paymentId: payment.paymentId,
        metadata: {
          provider: payment.selectedProvider || payment.provider,
          amount: refundAmount,
          errorCode: err?.errorCode || err?.code || "PROVIDER_REFUND_FAILED",
          reason: err?.message || "Provider refund failed",
        },
      });
      throw err;
    }

    if (this.repo.updateRefund && refund?.id) {
      refund =
        (await this.repo.updateRefund(refund.id, {
          providerRefundId: providerRefund.providerRefundId,
          status: providerRefund.status || REFUND_STATUSES.SUCCESS,
          rawResponse: providerRefund.raw || null,
        })) || {
          ...refund,
          providerRefundId: providerRefund.providerRefundId,
          status: providerRefund.status || REFUND_STATUSES.SUCCESS,
          rawResponse: providerRefund.raw || null,
        };
    }

    const allRefundsNow = await this.repo.listRefunds({ paymentId: payment.paymentId });
    const newRefundedTotal = roundMoney(
      allRefundsNow
        .filter((r) => String(r.status || "").toUpperCase() === REFUND_STATUSES.SUCCESS)
        .reduce((sum, r) => sum + Number(r.amount || 0), 0),
    );
    const effectiveRefundedTotal = Math.max(
      newRefundedTotal,
      roundMoney(alreadyRefunded + refundAmount),
    );
    const nextStatus =
      effectiveRefundedTotal >= totalAmount
        ? PAYMENT_STATUSES.REFUNDED
        : PAYMENT_STATUSES.PARTIALLY_REFUNDED;

    const latestPayment = (await this.repo.findPaymentByPublicId(payment.paymentId)) || payment;
    const updatedAfterRefund = canTransitionPaymentStatus(latestPayment.status, nextStatus) && latestPayment.status !== nextStatus
      ? await this.transitionPaymentStatus(latestPayment, nextStatus, {
          eventType: nextStatus === PAYMENT_STATUSES.REFUNDED ? "payment.refunded" : "payment.partially_refunded",
          refundedAmount: effectiveRefundedTotal,
          rawPayload: providerRefund.raw || null,
        })
      : await this.repo.updatePaymentByPublicId(payment.paymentId, {
          refundedAmount: effectiveRefundedTotal,
        });

    const shouldCancelSubscription =
      cancelSubscription === true ||
      (cancelSubscription === undefined && nextStatus === PAYMENT_STATUSES.REFUNDED);

    if (shouldCancelSubscription && typeof this.onPaymentRefunded === "function") {
      try {
        await this.onPaymentRefunded(updatedAfterRefund, {
          refund,
          nextStatus,
          source: "admin_refund",
          cancelSubscription: shouldCancelSubscription,
        });
      } catch (err) {
        logPaymentEvent(
          "payment.refund_hook_failed",
          { paymentId: updatedAfterRefund.paymentId, error: err?.message || "hook failed" },
          "warn",
        );
      }
    }

    logPaymentEvent("refund.confirmed", {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      refundId: refund.refundId,
      status: nextStatus,
    });

    await this.#audit("PAYMENT_REFUND_CREATED", {
      paymentId: payment.paymentId,
      refundId: refund.refundId,
      amount: refundAmount,
    });

    return refund;
  }

  // ---- Reconciliation ----
  async reconcilePayment(paymentId, { requestedBy = "platform_admin" } = {}) {
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");

    // Reconciliation MUST always resolve the exact processor locked to the payment
    const { adapter: provider } = await this.router.resolveLockedProvider(payment);
    let providerState = null;

    if (payment.providerPaymentId && typeof provider.getPaymentStatus === "function") {
      providerState = await provider.getPaymentStatus(payment.providerPaymentId);
    } else if (payment.providerPaymentId && typeof provider.getStatus === "function") {
      providerState = await provider.getStatus(payment.providerPaymentId);
    } else if (payment.providerOrderId && typeof provider.getOrderPayments === "function") {
      providerState = await provider.getOrderPayments(payment.providerOrderId);
    } else if (payment.providerOrderId && typeof provider.getStatus === "function") {
      providerState = await provider.getStatus(payment.providerOrderId);
    }

    if (!providerState) {
      logPaymentEvent("reconciliation.performed", {
        paymentId: payment.paymentId,
        merchantId: payment.merchantId,
        applicationId: payment.applicationId,
        provider: payment.provider,
        result: "no_provider_payment_found",
      });
      return {
        paymentId: payment.paymentId,
        previousStatus: payment.status,
        providerStatus: null,
        currentStatus: payment.status,
        changed: false,
        message: "No payment attempt found at provider yet.",
      };
    }

    const previousStatus = payment.status;
    let currentStatus = payment.status;
    let changed = false;

    const alreadySettledSuccess = [
      PAYMENT_STATUSES.SUCCESS,
      PAYMENT_STATUSES.PARTIALLY_REFUNDED,
      PAYMENT_STATUSES.REFUNDED,
    ].includes(payment.status);

    // Never silently downgrade a confirmed successful/refunded payment
    if (
      !alreadySettledSuccess &&
      providerState.status !== payment.status &&
      canTransitionPaymentStatus(payment.status, providerState.status)
    ) {
      await this.transitionPaymentStatus(payment, providerState.status, {
        eventType: "payment.reconciled",
        providerPaymentId: providerState.providerPaymentId || payment.providerPaymentId,
        paymentMethod: providerState.method || payment.paymentMethod,
        failureReason: providerState.failureReason || null,
        rawPayload: providerState.raw || null,
      });
      currentStatus = providerState.status;
      changed = true;
    }

    logPaymentEvent("reconciliation.performed", {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      applicationId: payment.applicationId,
      provider: payment.provider,
      requestedBy,
      previousStatus,
      providerStatus: providerState.status,
      currentStatus,
      changed,
    });

    await this.#audit("PAYMENT_RECONCILED", {
      paymentId: payment.paymentId,
      previousStatus,
      providerStatus: providerState.status,
      currentStatus,
      changed,
      requestedBy,
    });

    return {
      paymentId: payment.paymentId,
      previousStatus,
      providerStatus: providerState.status,
      currentStatus,
      changed,
    };
  }

  // ---- Platform Admin Dashboard & Queries ----
  async getDashboardMetrics({ from, to, environment } = {}) {
    const filterEnv =
      environment && ["TEST", "LIVE"].includes(String(environment).toUpperCase())
        ? String(environment).toUpperCase()
        : undefined;
    const [{ items: payments }, merchants, applications] = await Promise.all([
      this.repo.listPayments({ from, to, environment: filterEnv, limit: 200 }),
      this.repo.listMerchants(),
      this.repo.listApplications({ environment: filterEnv }),
    ]);

    const successful = payments.filter((p) =>
      [PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED, PAYMENT_STATUSES.REFUNDED].includes(p.status),
    );
    const failed = payments.filter((p) =>
      [PAYMENT_STATUSES.FAILED, PAYMENT_STATUSES.CANCELLED, PAYMENT_STATUSES.EXPIRED].includes(p.status),
    );
    const pending = payments.filter((p) =>
      [PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.INITIATED, PAYMENT_STATUSES.PROCESSING].includes(p.status),
    );

    const totalVolume = successful.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const settledCount = successful.length + failed.length;
    const successRate = settledCount > 0 ? Number(((successful.length / settledCount) * 100).toFixed(1)) : 0;

    const providerDistribution = {};
    const methodDistribution = {};
    const upiChannelDistribution = {};
    const providerStatsMap = {};
    for (const p of payments) {
      const prov = normalizeProviderName(p.selectedProvider || p.provider);
      providerDistribution[prov] = (providerDistribution[prov] || 0) + 1;

      if (!providerStatsMap[prov]) {
        providerStatsMap[prov] = {
          provider: prov,
          count: 0,
          successCount: 0,
          failureCount: 0,
          pendingCount: 0,
          refundSuccessCount: 0,
        };
      }
      providerStatsMap[prov].count += 1;
      if ([PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED, PAYMENT_STATUSES.REFUNDED].includes(p.status)) {
        providerStatsMap[prov].successCount += 1;
      } else if ([PAYMENT_STATUSES.FAILED, PAYMENT_STATUSES.CANCELLED, PAYMENT_STATUSES.EXPIRED].includes(p.status)) {
        providerStatsMap[prov].failureCount += 1;
      } else {
        providerStatsMap[prov].pendingCount += 1;
      }
      if ([PAYMENT_STATUSES.PARTIALLY_REFUNDED, PAYMENT_STATUSES.REFUNDED].includes(p.status)) {
        providerStatsMap[prov].refundSuccessCount += 1;
      }

      const normMethod = normalizePaymentMethod(p.paymentMethod);
      const m =
        normMethod ||
        (p.status === PAYMENT_STATUSES.CREATED ? "Pending (Not selected)" : "Not specified");
      methodDistribution[m] = (methodDistribution[m] || 0) + 1;
      if (normMethod === PAYMENT_METHODS.UPI) {
        const ch =
          p.paymentChannel || normalizeUpiChannel(p.upiApp) || "OTHER_UPI";
        upiChannelDistribution[ch] = (upiChannelDistribution[ch] || 0) + 1;
      }
    }

    const allAttempts = this.repo.listAllAttempts
      ? await this.repo.listAllAttempts(500)
      : [];
    const totalCount = payments.length || 1;
    const providerMetrics = Object.values(providerStatsMap).map((s) => {
      const settled = s.successCount + s.failureCount;
      const latItems = allAttempts.filter(
        (a) => normalizeProviderName(a.provider) === s.provider && a.responseTimeMs !== null && a.responseTimeMs !== undefined,
      );
      const avgLatencyMs = latItems.length
        ? Math.round(latItems.reduce((sum, a) => sum + Number(a.responseTimeMs), 0) / latItems.length)
        : null;
      return {
        ...s,
        sharePercent: Number(((s.count / totalCount) * 100).toFixed(1)),
        successRate: settled > 0 ? Number(((s.successCount / settled) * 100).toFixed(1)) : 0,
        avgLatencyMs,
      };
    });

    return {
      totalPaymentVolume: Number(totalVolume.toFixed(2)),
      successfulPayments: successful.length,
      failedPayments: failed.length,
      pendingPayments: pending.length,
      successRate,
      activeMerchants: merchants.filter((m) => m.status === "ACTIVE").length,
      activeApplications: applications.filter((a) => a.isActive).length,
      providerDistribution,
      providerMetrics,
      methodDistribution,
      upiChannelDistribution,
      recentTransactions: payments.slice(0, 10),
    };
  }

  async getProductionReadiness(applicationId) {
    const app = await this.repo.findApplicationById(applicationId);
    if (!app) throw new AppError("Application not found.", 404, "APPLICATION_NOT_FOUND");
    const configs = await this.repo.listProviderConfigs({ applicationId });
    const activeConfigs = configs.filter((c) => c.isActive);
    const hasCredsConfig = activeConfigs.some((c) => this.router.isConfigUsable(c));
    const hasWebhookConnected = activeConfigs.some(
      (c) => Boolean(c.webhookConnected || c.webhookSecretEncrypted),
    );
    const hasEncryption = Boolean(this.encryption && typeof this.encryption.encrypt === "function");
    const origins = Array.isArray(app.allowedOrigins) ? app.allowedOrigins : [];
    const httpsWebhookOk = !app.clientWebhookUrl || isValidWebhookTargetUrl(app.clientWebhookUrl, { environment: "LIVE" });
    const httpsSuccessOk = !app.defaultSuccessUrl || isValidRedirectUrl(app.defaultSuccessUrl, origins, { environment: "LIVE" });
    const httpsFailureOk = !app.defaultFailureUrl || isValidRedirectUrl(app.defaultFailureUrl, origins, { environment: "LIVE" });
    const hasConfigErrors = configs.some(
      (c) => c.isActive && String(c.healthStatus || "").toUpperCase() === "CONFIGURATION_ERROR",
    );
    const hasLimits =
      Number(app.maxPaymentAmount ?? DEFAULT_PAYMENT_LIMITS.maxPaymentAmount) > 0 &&
      Number(app.minPaymentAmount ?? DEFAULT_PAYMENT_LIMITS.minPaymentAmount) > 0;
    const providerTested = activeConfigs.some((c) => Boolean(c.lastHealthCheckAt));
    const providerCertified = activeConfigs.some((c) =>
      ["SANDBOX_VALIDATED", "LIVE_READY", "LIVE_ACTIVE"].includes(
        String(c.certificationStatus || "").toUpperCase(),
      ),
    );
    const envCheck = validatePaymentEnvironment(process.env);
    const openCriticalAlerts = this.repo.listSecurityAlerts
      ? (await this.repo.listSecurityAlerts({ status: "OPEN", severity: "critical", applicationId }))
          .length
      : 0;
    const twoFactorPolicy = await this.#getRealTwoFactorPolicy();
    const twoFactorChallengeWired = Boolean(this.twoFactorLoginChallengeEnabled);
    const twoFactorEnabled = twoFactorPolicy.compliant && twoFactorChallengeWired;
    const recentAuthEnforced =
      process.env.NODE_ENV === "production" ||
      process.env.PAYMENT_ENFORCE_RECENT_AUTH === "true";
    const csrfOk = Boolean(this.csrfProtectionEnabled);
    const headersOk = Boolean(this.securityHeadersEnabled);
    const rateLimitOk = Boolean(this.rateLimitingEnabled);

    const checks = [
      { key: "provider_credentials", label: "Provider credentials configured", passed: hasCredsConfig, required: true, verificationType: hasCredsConfig ? "AUTOMATED" : "FAILED" },
      { key: "secrets_encrypted", label: "Secret encryption enabled", passed: hasEncryption, required: true, verificationType: hasEncryption ? "AUTOMATED" : "FAILED" },
      { key: "webhook_verification", label: "Provider webhook verification configured", passed: hasWebhookConnected, required: true, verificationType: hasWebhookConnected ? "AUTOMATED" : "FAILED" },
      { key: "https_webhook", label: "HTTPS client webhook URL", passed: httpsWebhookOk, required: true, verificationType: httpsWebhookOk ? "AUTOMATED" : "FAILED" },
      { key: "allowed_origins", label: "Allowed origins configured", passed: origins.length > 0, required: true, verificationType: origins.length > 0 ? "AUTOMATED" : "FAILED" },
      { key: "https_redirects", label: "HTTPS success/failure URLs", passed: httpsSuccessOk && httpsFailureOk, required: true, verificationType: httpsSuccessOk && httpsFailureOk ? "AUTOMATED" : "FAILED" },
      { key: "client_webhook_secret", label: "Client webhook secret configured", passed: !app.clientWebhookUrl || Boolean(app.webhookSecretEncrypted), required: true, verificationType: (!app.clientWebhookUrl || Boolean(app.webhookSecretEncrypted)) ? "AUTOMATED" : "FAILED" },
      { key: "provider_test_check", label: "Provider configuration tested", passed: providerTested, required: false, verificationType: providerTested ? "AUTOMATED" : "NOT_VERIFIED" },
      { key: "provider_certified", label: "Payment gateway test completed", passed: providerCertified, required: true, verificationType: providerCertified ? "OPERATOR_ATTESTED" : "NOT_VERIFIED" },
      { key: "routing_configured", label: "Routing mode configured", passed: ["PRIORITY", "FIXED"].includes(String(app.routingMode || "PRIORITY").toUpperCase()), required: true, verificationType: "AUTOMATED" },
      { key: "api_credentials", label: "API credentials generated", passed: Boolean(app.apiKey && app.apiSecretHash), required: true, verificationType: Boolean(app.apiKey && app.apiSecretHash) ? "AUTOMATED" : "FAILED" },
      { key: "payment_limits", label: "Payment limits configured", passed: hasLimits, required: true, verificationType: hasLimits ? "AUTOMATED" : "FAILED" },
      { key: "audit_logging", label: "Immutable audit logging enabled", passed: Boolean(this.repo.createAuditLog || this.auditLogFn), required: true, verificationType: Boolean(this.repo.createAuditLog || this.auditLogFn) ? "AUTOMATED" : "FAILED" },
      { key: "security_headers", label: "Checkout CSP & security headers enabled", passed: headersOk, required: true, verificationType: headersOk ? "AUTOMATED" : "NOT_VERIFIED" },
      { key: "rate_limiting", label: "Per-endpoint rate limiting enabled", passed: rateLimitOk, required: true, verificationType: rateLimitOk ? "AUTOMATED" : "NOT_VERIFIED" },
      { key: "csrf_protection", label: "CSRF Origin protection enabled", passed: csrfOk, required: true, verificationType: csrfOk ? "AUTOMATED" : "NOT_VERIFIED" },
      { key: "recent_auth", label: "Recent-auth protection enabled (15 min)", passed: recentAuthEnforced, required: true, verificationType: recentAuthEnforced ? "AUTOMATED" : "NOT_VERIFIED" },
      { key: "two_factor_policy", label: "2FA for privileged payment admins", passed: twoFactorEnabled, required: true, verificationType: twoFactorEnabled ? "AUTOMATED" : "FAILED" },
      { key: "env_config_valid", label: "Production env & secret strength", passed: envCheck.ok, required: true, verificationType: envCheck.ok ? "AUTOMATED" : "FAILED" },
      { key: "no_critical_alerts", label: "No unresolved critical security alerts", passed: openCriticalAlerts === 0, required: true, verificationType: openCriticalAlerts === 0 ? "AUTOMATED" : "FAILED" },
      { key: "no_config_errors", label: "No unresolved provider config errors", passed: !hasConfigErrors, required: true, verificationType: !hasConfigErrors ? "AUTOMATED" : "FAILED" },
    ];

    const blocked = checks.some((c) => c.required && !c.passed);
    return {
      applicationId: app.id,
      applicationName: app.name,
      environment: app.environment,
      status: blocked ? "BLOCKED" : "READY",
      checks,
    };
  }

  async updateSecurityAlertStatus(id, status) {
    if (!this.repo.updateSecurityAlertStatus) {
      throw new AppError("Security alerts repository unavailable.", 501, "NOT_IMPLEMENTED");
    }
    const updated = await this.repo.updateSecurityAlertStatus(id, status);
    if (!updated) throw new AppError("Security alert not found.", 404, "ALERT_NOT_FOUND");
    return updated;
  }

  async reconcileStuckPayments(thresholdMinutes = 15) {
    if (!this.repo.listStuckPayments) {
      return { scanned: 0, reconciled: 0, results: [] };
    }
    const stuck = await this.repo.listStuckPayments(thresholdMinutes, 50);
    const results = [];
    for (const p of stuck) {
      try {
        const res = await this.reconcilePayment(p.paymentId, { requestedBy: "stuck_recovery" });
        results.push(res);
      } catch (err) {
        results.push({ paymentId: p.paymentId, error: err.errorCode || "RECONCILE_FAILED" });
      }
    }
    return {
      scanned: stuck.length,
      reconciled: results.filter((r) => r.changed).length,
      results,
    };
  }

  async getOperationalHealth() {
    const configs = await this.repo.listProviderConfigs();
    const envCheck = validatePaymentEnvironment(process.env);
    const providers = configs.map((c) => this.#safeProviderConfig(c));
    return {
      status: envCheck.ok ? "HEALTHY" : "DEGRADED",
      environment: envCheck.environment,
      envWarnings: envCheck.warnings,
      envErrors: envCheck.errors,
      providers,
    };
  }

  async #getRealTwoFactorPolicy() {
    if (this.repo.dataSource?.query) {
      try {
        const admins = await this.repo.dataSource.query(
          `SELECT u.id, COALESCE(t.enabled, false) AS two_factor_enabled
           FROM users u
           LEFT JOIN admin_two_factor_auth t ON t.user_id = u.id
           WHERE u.is_active = true AND u.platform_role = 'PLATFORM_ADMIN'`,
        );
        const total = admins.length;
        const enabled = admins.filter((a) => a.two_factor_enabled === true).length;
        return {
          infrastructureAvailable: true,
          totalPrivilegedAdmins: total,
          adminsWithTwoFactor: enabled,
          compliant: total > 0 && enabled === total,
          status: total > 0 && enabled === total ? "PASS" : "BLOCKED",
        };
      } catch {
        // Fallback when table isn't available in lightweight unit tests
      }
    }
    return {
      infrastructureAvailable: false,
      totalPrivilegedAdmins: 0,
      adminsWithTwoFactor: 0,
        // Payment 2FA policy is authoritative in platform_configs under
        // PAYMENT_ACTION_2FA_ENABLED. Missing infrastructure fails secure.
        compliant: false,
        status: "BLOCKED",
    };
  }

  async #getLatestBackupStatus() {
    if (this.repo.dataSource?.query) {
      try {
        const rows = await this.repo.dataSource.query(
          `SELECT backup_created_at, backup_file_name, backup_size_bytes, encrypted, restore_tested_at, restore_status, encrypted_secret_verified, table_counts
           FROM payment_backup_audits ORDER BY backup_created_at DESC LIMIT 1`,
        );
        if (rows[0]) {
          const r = rows[0];
          return {
            automatedPaymentBackup: r.encrypted ? "CONFIGURED" : "UNENCRYPTED",
            restoreVerification: r.restore_status || "NOT_TESTED",
            encryptedSecretRestore: r.encrypted_secret_verified ? "PASS" : "NOT_TESTED",
            lastBackupAt: r.backup_created_at,
            lastRestoreTestedAt: r.restore_tested_at,
            backupFileName: r.backup_file_name,
            backupSizeBytes: Number(r.backup_size_bytes || 0),
            tableCounts: r.table_counts || null,
          };
        }
      } catch {
        // Ignore if table not present in unit tests
      }
    }
    return {
      automatedPaymentBackup: "NOT_CONFIGURED",
      restoreVerification: "NOT_TESTED",
      encryptedSecretRestore: "NOT_TESTED",
    };
  }

  async getSecurityOverview() {
    const [apps, merchants, configs, auditLogs, alerts, twoFactorPolicy, backupStatus] = await Promise.all([
      this.repo.listApplications(),
      this.repo.listMerchants(),
      this.repo.listProviderConfigs(),
      this.repo.listAuditLogs ? this.repo.listAuditLogs({ limit: 50 }) : Promise.resolve([]),
      this.repo.listSecurityAlerts ? this.repo.listSecurityAlerts() : Promise.resolve([]),
      this.#getRealTwoFactorPolicy(),
      this.#getLatestBackupStatus(),
    ]);
    const merchantMap = new Map(merchants.map((m) => [m.id, m]));
    const applications = await Promise.all(
      apps.map(async (app) => {
        const readiness = await this.getProductionReadiness(app.id);
        const appProviders = configs
          .filter((c) => c.applicationId === app.id)
          .map((c) => this.#safeProviderConfig(c));
        const ageBase = app.rotatedAt || app.createdAt;
        const credentialAgeDays = ageBase
          ? Math.max(0, Math.floor((Date.now() - new Date(ageBase).getTime()) / (24 * 60 * 60 * 1000)))
          : 0;
        return {
          ...this.#safeApp(app),
          merchantName: merchantMap.get(app.merchantId)?.name || "Unknown",
          credentialAgeDays,
          readiness,
          providers: appProviders,
        };
      }),
    );

    return {
      applications,
      auditLogs,
      alerts,
      securityAlerts: this.securityAlerts.getSummary(),
      envValidation: validatePaymentEnvironment(process.env),
      authPolicy: {
        recentAuthWindowMinutes: Number(process.env.PAYMENT_RECENT_AUTH_WINDOW_MINUTES || 15),
        recentAuthEnforced: process.env.NODE_ENV === "production" || process.env.PAYMENT_ENFORCE_RECENT_AUTH === "true",
        twoFactorEnabled: twoFactorPolicy.compliant,
        twoFactorPolicy,
      },
      backupStatus,
    };
  }

  async getTransactionDetail(paymentId, { includeFeeBreakdown = false } = {}) {
    const payment = await this.repo.findPaymentByPublicId(paymentId);
    if (!payment) throw new AppError("Payment not found.", 404, "PAYMENT_NOT_FOUND");
    const [merchant, application, transactions, attempts, refunds, webhooks] = await Promise.all([
      this.repo.findMerchantById(payment.merchantId),
      this.repo.findApplicationById(payment.applicationId),
      this.repo.listTransactionsForPayment(paymentId),
      this.repo.listAttemptsForPayment ? this.repo.listAttemptsForPayment(paymentId) : Promise.resolve([]),
      this.repo.listRefunds({ paymentId }),
      this.repo.listClientWebhooks({ paymentId }),
    ]);

    let feeBreakdown = null;
    if (
      includeFeeBreakdown &&
      payment.providerPaymentId &&
      [PAYMENT_STATUSES.SUCCESS, PAYMENT_STATUSES.PARTIALLY_REFUNDED].includes(payment.status)
    ) {
      try {
        const { adapter } = await this.router.resolveLockedProvider(payment);
        if (typeof adapter.getPaymentStatus === "function") {
          const providerState = await adapter.getPaymentStatus(payment.providerPaymentId);
          const raw = providerState?.raw;
          if (raw && Number.isFinite(Number(raw.amount)) && raw.fee !== undefined && raw.fee !== null) {
            const amountPaise = Number(raw.amount);
            const feePaise = Number(raw.fee || 0);
            const taxPaise = Number(raw.tax || 0);
            const grossAmount = roundMoney(amountPaise / 100);
            const gatewayFee = roundMoney(feePaise / 100);
            const gatewayTax = roundMoney(taxPaise / 100);
            const netAfterCharges = Math.max(0, roundMoney((amountPaise - feePaise) / 100));
            const alreadyRefunded = roundMoney(payment.refundedAmount || 0);
            feeBreakdown = {
              grossAmount,
              gatewayFee,
              gatewayTax,
              netAfterCharges,
              alreadyRefunded,
              netRefundable: Math.max(0, roundMoney(netAfterCharges - alreadyRefunded)),
              source: String(payment.provider || "PROVIDER").toUpperCase(),
            };
          }
        }
      } catch {
        // Non-blocking: still return transaction details even if provider fee fetch fails
        feeBreakdown = null;
      }
    }

    return {
      payment,
      merchant: merchant ? { id: merchant.id, name: merchant.name, logoUrl: merchant.logoUrl } : null,
      application: application ? this.#safeApp(application) : null,
      transactions,
      attempts,
      refunds,
      webhooks,
      feeBreakdown,
    };
  }
}
