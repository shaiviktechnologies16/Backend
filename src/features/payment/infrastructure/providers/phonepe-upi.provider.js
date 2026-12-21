import crypto from "node:crypto";
import { AppError } from "../../../../common/errors/AppError.js";
import { UpiPaymentProvider } from "../../domain/providers/upi-payment-provider.interface.js";
import {
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  normalizeUpiChannel,
} from "../../domain/constants/payment-statuses.js";
import { toMinorUnits } from "../../domain/services/payment-security.utils.js";

export const PHONEPE_CAPABILITIES = Object.freeze({
  upiIntent: true,
  dynamicQr: false,
  refunds: true,
  partialRefunds: true,
  webhooks: true,
});

const PHONEPE_STATUS_MAP = Object.freeze({
  COMPLETED: PAYMENT_STATUSES.SUCCESS,
  PENDING: PAYMENT_STATUSES.PROCESSING,
  FAILED: PAYMENT_STATUSES.FAILED,
});

const PHONEPE_EVENT_STATUS_MAP = Object.freeze({
  "checkout.order.completed": PAYMENT_STATUSES.SUCCESS,
  "checkout.order.failed": PAYMENT_STATUSES.FAILED,
  "pg.refund.completed": PAYMENT_STATUSES.REFUNDED,
  "pg.refund.failed": PAYMENT_STATUSES.FAILED,
});

/**
 * Official PhonePe Payment Gateway (PG) API v2 adapter.
 * Sandbox:    https://api-preprod.phonepe.com/apis/pg-sandbox
 * Production: https://api.phonepe.com/apis/pg
 */
export class PhonePeUpiProvider extends UpiPaymentProvider {
  #cachedToken = null;
  #tokenExpiresAt = 0;

  constructor({
    clientId,
    clientSecret,
    clientVersion = "1",
    webhookUsername = "",
    webhookPassword = "",
    environment = "TEST",
    timeoutMs = 8000,
    httpFetch = globalThis.fetch,
  } = {}) {
    super();
    this.clientId = String(clientId || "").trim();
    this.clientSecret = String(clientSecret || "").trim();
    this.clientVersion = String(clientVersion || "1").trim();
    this.webhookUsername = String(webhookUsername || "").trim();
    this.webhookPassword = String(webhookPassword || "").trim();
    this.environment = String(environment || "TEST").toUpperCase() === "LIVE" ? "LIVE" : "TEST";
    this.baseUrl =
      this.environment === "LIVE"
        ? "https://api.phonepe.com/apis/pg"
        : "https://api-preprod.phonepe.com/apis/pg-sandbox";
    this.timeoutMs = timeoutMs;
    this.httpFetch = httpFetch;
  }

  get providerName() {
    return PAYMENT_PROVIDERS.PHONEPE_PG;
  }

  get capabilities() {
    return PHONEPE_CAPABILITIES;
  }

  #assertCredentials() {
    if (!this.clientId || !this.clientSecret) {
      throw new AppError(
        "PhonePe PG credentials (clientId, clientSecret) are not configured.",
        503,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }
  }

  async #getAccessToken() {
    this.#assertCredentials();
    if (this.#cachedToken && Date.now() < this.#tokenExpiresAt - 30_000) {
      return this.#cachedToken;
    }

    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      client_version: this.clientVersion,
      grant_type: "client_credentials",
    });

    let response;
    try {
      response = await this.httpFetch(`${this.baseUrl}/v1/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      throw new AppError(
        isTimeout ? "PhonePe OAuth request timed out." : "Failed to connect to PhonePe OAuth API.",
        503,
        isTimeout ? "PROVIDER_TIMEOUT" : "PROVIDER_NETWORK_ERROR",
      );
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      throw new AppError("PhonePe OAuth returned malformed JSON.", 502, "PROVIDER_MALFORMED_RESPONSE");
    }

    if (!response.ok || !data?.access_token) {
      throw new AppError(
        data?.message || `PhonePe OAuth failed (${response.status}).`,
        response.status === 401 ? 401 : 502,
        response.status === 401 ? "PROVIDER_AUTH_FAILED" : "PROVIDER_API_ERROR",
      );
    }

    this.#cachedToken = data.access_token;
    const expiresAtMs = data.expires_at ? Number(data.expires_at) * 1000 : Date.now() + 10 * 60 * 1000;
    this.#tokenExpiresAt = expiresAtMs;
    return this.#cachedToken;
  }

  async #request(path, options = {}) {
    const token = await this.#getAccessToken();
    let response;
    try {
      response = await this.httpFetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          Authorization: `O-Bearer ${token}`,
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      throw new AppError(
        isTimeout ? "PhonePe PG request timed out." : "Failed to communicate with PhonePe PG API.",
        503,
        isTimeout ? "PROVIDER_TIMEOUT" : "PROVIDER_NETWORK_ERROR",
      );
    }

    let data = null;
    try {
      const rawText = await response.text();
      if (rawText) data = JSON.parse(rawText);
    } catch {
      if (response.ok) {
        throw new AppError("PhonePe PG returned malformed JSON.", 502, "PROVIDER_MALFORMED_RESPONSE");
      }
      data = null;
    }

    if (response.status === 401) {
      this.#cachedToken = null;
      throw new AppError(data?.message || "PhonePe authentication failed.", 401, "PROVIDER_AUTH_FAILED");
    }
    if (!response.ok) {
      throw new AppError(
        data?.message || `PhonePe PG API error (${response.status}).`,
        response.status >= 500 ? 502 : 400,
        "PROVIDER_API_ERROR",
      );
    }
    return data;
  }

  async createPayment({
    paymentId,
    amount,
    amountPaise,
    currency = "INR",
    redirectUrl,
    referenceId,
  }) {
    const paise = amountPaise ?? toMinorUnits(amount);
    if (!Number.isSafeInteger(paise) || paise < 100) {
      throw new AppError("Amount must be at least ₹1.00 (100 paise).", 400, "INVALID_AMOUNT");
    }

    const data = await this.#request("/checkout/v2/pay", {
      method: "POST",
      body: JSON.stringify({
        merchantOrderId: paymentId,
        amount: paise,
        paymentFlow: {
          type: "PG_CHECKOUT",
          merchantUrls: {
            redirectUrl: redirectUrl || undefined,
          },
        },
        metaInfo: {
          udf1: referenceId || paymentId,
        },
      }),
    });

    return {
      providerOrderId: data?.orderId || paymentId,
      providerReference: data?.orderId || paymentId,
      redirectUrl: data?.redirectUrl || null,
      amount: Number(amount ?? paise / 100),
      currency: String(currency).toUpperCase(),
      status: PAYMENT_STATUSES.INITIATED,
      raw: data,
    };
  }

  async createIntent(paymentId, channel = "OTHER_UPI", context = {}) {
    const normalizedChannel = normalizeUpiChannel(channel) || "OTHER_UPI";
    return {
      channel: normalizedChannel,
      app: normalizedChannel,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: normalizedChannel,
      provider: this.providerName,
      providerOrderId: context.providerOrderId || paymentId,
      mode: "REDIRECT_URL",
      redirectUrl: context.redirectUrl || null,
      qrSupported: false,
    };
  }

  async createUpiIntent(paymentId, app, context) {
    return this.createIntent(paymentId, app, context);
  }

  async createQr() {
    throw new AppError(
      "Dynamic UPI QR is not enabled on PhonePe PG Standard Checkout v2.",
      501,
      "UPI_QR_NOT_SUPPORTED",
    );
  }

  async getStatus(merchantOrderId) {
    if (!merchantOrderId) {
      throw new AppError("PhonePe order ID is required.", 400, "MISSING_ORDER_ID");
    }
    const data = await this.#request(
      `/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status?details=true`,
      { method: "GET" },
    );
    const state = String(data?.state || "").toUpperCase();
    const mappedStatus = PHONEPE_STATUS_MAP[state] || PAYMENT_STATUSES.PROCESSING;
    const latestDetail = Array.isArray(data?.paymentDetails) ? data.paymentDetails[0] : null;

    return {
      status: mappedStatus,
      providerOrderId: data?.orderId || merchantOrderId,
      providerPaymentId: latestDetail?.transactionId || data?.orderId || undefined,
      amount: data?.amount ? Number(data.amount) / 100 : undefined,
      currency: "INR",
      method: PAYMENT_METHODS.UPI,
      paymentChannel: normalizeUpiChannel(latestDetail?.paymentMode) || null,
      failureReason: data?.errorCode || latestDetail?.errorCode || undefined,
      raw: data,
    };
  }

  async getPaymentStatus(providerPaymentId) {
    return this.getStatus(providerPaymentId);
  }

  async verifyPayment({ providerOrderId, expectedAmount }) {
    const statusInfo = await this.getStatus(providerOrderId);
    if (
      expectedAmount !== undefined &&
      statusInfo.amount !== undefined &&
      toMinorUnits(statusInfo.amount) !== toMinorUnits(expectedAmount)
    ) {
      throw new AppError("PhonePe payment amount mismatch.", 409, "PAYMENT_MISMATCH");
    }
    return {
      verified: statusInfo.status === PAYMENT_STATUSES.SUCCESS,
      ...statusInfo,
    };
  }

  async refund({ providerOrderId, providerPaymentId, amount, refundId }) {
    const paise = toMinorUnits(amount);
    if (!Number.isSafeInteger(paise) || paise < 100) {
      throw new AppError("Refund amount must be at least ₹1.00 (100 paise).", 400, "INVALID_REFUND_AMOUNT");
    }
    const merchantRefundId = refundId || `ref_pp_${crypto.randomBytes(6).toString("hex")}`;
    const originalMerchantOrderId = providerOrderId || providerPaymentId;
    const data = await this.#request("/payments/v2/refund", {
      method: "POST",
      body: JSON.stringify({
        merchantRefundId,
        originalMerchantOrderId,
        amount: paise,
      }),
    });

    const state = String(data?.state || "").toUpperCase();
    return {
      providerRefundId: data?.refundId || merchantRefundId,
      status: state === "COMPLETED" ? "SUCCESS" : state === "FAILED" ? "FAILED" : "PROCESSING",
      amount: data?.amount ? Number(data.amount) / 100 : Number(amount),
      currency: "INR",
      raw: data,
    };
  }

  async getRefundStatus(merchantRefundId) {
    const data = await this.#request(
      `/payments/v2/refund/${encodeURIComponent(merchantRefundId)}/status`,
      { method: "GET" },
    );
    const state = String(data?.state || "").toUpperCase();
    return {
      providerRefundId: data?.refundId || merchantRefundId,
      status: state === "COMPLETED" ? "SUCCESS" : state === "FAILED" ? "FAILED" : "PROCESSING",
      raw: data,
    };
  }

  /**
   * PhonePe PG v2 verifies incoming webhooks via Authorization header = SHA256(username:password).
   */
  async verifyWebhook(payloadBuffer, authorizationHeader) {
    if (!this.webhookUsername || !this.webhookPassword) {
      throw new AppError(
        "PhonePe webhook username/password are not configured.",
        503,
        "PROVIDER_WEBHOOK_SECRET_MISSING",
      );
    }

    const expectedHex = crypto
      .createHash("sha256")
      .update(`${this.webhookUsername}:${this.webhookPassword}`)
      .digest("hex");
    const receivedHex = String(authorizationHeader || "").trim().toLowerCase();
    const expectedBuf = Buffer.from(expectedHex, "utf8");
    const receivedBuf = Buffer.from(receivedHex, "utf8");

    if (
      receivedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      throw new AppError(
        "Invalid PhonePe webhook authorization signature.",
        401,
        "INVALID_WEBHOOK_SIGNATURE",
      );
    }

    const rawBuf = Buffer.isBuffer(payloadBuffer)
      ? payloadBuffer
      : Buffer.from(String(payloadBuffer ?? ""), "utf8");
    let parsed;
    try {
      parsed = JSON.parse(rawBuf.toString("utf8"));
    } catch {
      throw new AppError("Invalid PhonePe webhook JSON payload.", 400, "INVALID_WEBHOOK_PAYLOAD");
    }

    const eventType = String(parsed?.event || parsed?.type || "unknown");
    const payload = parsed?.payload || {};
    const state = String(payload?.state || "").toUpperCase();

    return {
      eventId: parsed?.eventId || `${eventType}:${payload?.merchantOrderId || payload?.orderId || payload?.refundId || crypto.createHash("sha256").update(rawBuf).digest("hex").slice(0, 16)}`,
      eventType,
      shaivikStatus: PHONEPE_STATUS_MAP[state] || PHONEPE_EVENT_STATUS_MAP[eventType] || null,
      providerOrderId: payload?.merchantOrderId || payload?.orderId || undefined,
      providerPaymentId: payload?.orderId || payload?.transactionId || undefined,
      providerRefundId: payload?.refundId || payload?.merchantRefundId || undefined,
      providerReference: payload?.orderId || undefined,
      amount: payload?.amount !== undefined ? Number(payload.amount) / 100 : undefined,
      currency: "INR",
      method: PAYMENT_METHODS.UPI,
      failureReason: payload?.errorCode || undefined,
      raw: parsed,
    };
  }
}
