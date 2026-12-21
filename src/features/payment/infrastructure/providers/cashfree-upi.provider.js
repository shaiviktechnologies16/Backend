import crypto from "node:crypto";
import { AppError } from "../../../../common/errors/AppError.js";
import { UpiPaymentProvider } from "../../domain/providers/upi-payment-provider.interface.js";
import {
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  UPI_CHANNELS,
  normalizePaymentMethod,
  normalizeUpiChannel,
} from "../../domain/constants/payment-statuses.js";
import { roundMoney } from "../../domain/services/payment-security.utils.js";

export const CASHFREE_CAPABILITIES = Object.freeze({
  upiIntent: true,
  dynamicQr: true,
  refunds: true,
  partialRefunds: true,
  webhooks: true,
});

const CASHFREE_API_VERSION = "2025-01-01";

const CASHFREE_ORDER_STATUS_MAP = Object.freeze({
  PAID: PAYMENT_STATUSES.SUCCESS,
  ACTIVE: PAYMENT_STATUSES.PROCESSING,
  EXPIRED: PAYMENT_STATUSES.EXPIRED,
  TERMINATED: PAYMENT_STATUSES.CANCELLED,
});

/**
 * Official Cashfree Payments PG API (2025-01-01) adapter.
 * Sandbox:    https://sandbox.cashfree.com/pg
 * Production: https://api.cashfree.com/pg
 */
export class CashfreeUpiProvider extends UpiPaymentProvider {
  constructor({
    clientId,
    clientSecret,
    webhookSecret,
    environment = "TEST",
    timeoutMs = 8000,
    httpFetch = globalThis.fetch,
  } = {}) {
    super();
    this.clientId = String(clientId || "").trim();
    this.clientSecret = String(clientSecret || "").trim();
    this.webhookSecret = String(webhookSecret || clientSecret || "").trim();
    this.environment = String(environment || "TEST").toUpperCase() === "LIVE" ? "LIVE" : "TEST";
    this.baseUrl =
      this.environment === "LIVE"
        ? "https://api.cashfree.com/pg"
        : "https://sandbox.cashfree.com/pg";
    this.timeoutMs = timeoutMs;
    this.httpFetch = httpFetch;
  }

  get providerName() {
    return PAYMENT_PROVIDERS.CASHFREE;
  }

  get capabilities() {
    return CASHFREE_CAPABILITIES;
  }

  #assertCredentials() {
    if (!this.clientId || !this.clientSecret) {
      throw new AppError(
        "Cashfree credentials (clientId, clientSecret) are not configured.",
        503,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }
  }

  async #request(path, options = {}) {
    this.#assertCredentials();
    let response;
    try {
      response = await this.httpFetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          "x-api-version": CASHFREE_API_VERSION,
          "x-client-id": this.clientId,
          "x-client-secret": this.clientSecret,
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      throw new AppError(
        isTimeout ? "Cashfree API request timed out." : "Failed to connect to Cashfree API.",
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
        throw new AppError("Cashfree returned malformed JSON.", 502, "PROVIDER_MALFORMED_RESPONSE");
      }
      data = null;
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        data?.message || "Cashfree authentication failed.",
        401,
        "PROVIDER_AUTH_FAILED",
      );
    }
    if (!response.ok) {
      throw new AppError(
        data?.message || `Cashfree API error (${response.status}).`,
        response.status >= 500 ? 502 : 400,
        "PROVIDER_API_ERROR",
      );
    }
    return data;
  }

  async createPayment({
    paymentId,
    amount,
    currency = "INR",
    customer = {},
    description,
    referenceId,
  }) {
    const safeAmount = roundMoney(amount);
    if (!Number.isFinite(safeAmount) || safeAmount < 1) {
      throw new AppError("Amount must be at least ₹1.00.", 400, "INVALID_AMOUNT");
    }

    const data = await this.#request("/orders", {
      method: "POST",
      body: JSON.stringify({
        order_id: paymentId,
        order_amount: safeAmount,
        order_currency: String(currency).toUpperCase(),
        order_note: description || referenceId || paymentId,
        customer_details: {
          customer_id: String(customer.phone || customer.email || paymentId).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48),
          customer_name: customer.name || "Customer",
          customer_email: customer.email || "customer@shaivikpayments.local",
          customer_phone: String(customer.phone || "9999999999").replace(/\D/g, "").slice(-10) || "9999999999",
        },
      }),
    });

    return {
      providerOrderId: data?.order_id || paymentId,
      providerReference: data?.payment_session_id || null,
      paymentSessionId: data?.payment_session_id || null,
      amount: safeAmount,
      currency: String(currency).toUpperCase(),
      status: PAYMENT_STATUSES.INITIATED,
      raw: data,
    };
  }

  async createIntent(paymentId, channel = "OTHER_UPI", context = {}) {
    const normalizedChannel = normalizeUpiChannel(channel) || UPI_CHANNELS.OTHER_UPI;
    const sessionId = context.paymentSessionId || context.providerReference;
    if (!sessionId) {
      return {
        channel: normalizedChannel,
        app: normalizedChannel,
        paymentMethod: PAYMENT_METHODS.UPI,
        paymentChannel: normalizedChannel,
        provider: this.providerName,
        providerOrderId: context.providerOrderId || paymentId,
        mode: "SESSION_REQUIRED",
        qrSupported: true,
      };
    }

    const data = await this.#request("/orders/sessions", {
      method: "POST",
      body: JSON.stringify({
        payment_session_id: sessionId,
        payment_method: {
          upi: { channel: "link" },
        },
      }),
    });

    return {
      channel: normalizedChannel,
      app: normalizedChannel,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: normalizedChannel,
      provider: this.providerName,
      providerOrderId: context.providerOrderId || paymentId,
      mode: "UPI_INTENT_LINK",
      intentPayload: data?.data?.payload || null,
      qrSupported: true,
      raw: data,
    };
  }

  async createUpiIntent(paymentId, app, context) {
    return this.createIntent(paymentId, app, context);
  }

  async createQr(paymentId, context = {}) {
    const sessionId = context.paymentSessionId || context.providerReference;
    if (!sessionId) {
      throw new AppError(
        "Cashfree payment_session_id is required to generate dynamic QR.",
        400,
        "PROVIDER_SESSION_MISSING",
      );
    }
    const data = await this.#request("/orders/sessions", {
      method: "POST",
      body: JSON.stringify({
        payment_session_id: sessionId,
        payment_method: {
          upi: { channel: "qrcode" },
        },
      }),
    });

    return {
      providerQrId: data?.cf_payment_id ? String(data.cf_payment_id) : paymentId,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: UPI_CHANNELS.UPI_QR,
      provider: this.providerName,
      qrImageUrl: data?.data?.payload?.qrcode || null,
      qrPayload: null,
      status: "active",
      raw: data,
    };
  }

  async getStatus(orderId) {
    const data = await this.#request(`/orders/${encodeURIComponent(orderId)}`, {
      method: "GET",
    });
    const orderStatus = String(data?.order_status || "").toUpperCase();
    return {
      status: CASHFREE_ORDER_STATUS_MAP[orderStatus] || PAYMENT_STATUSES.PROCESSING,
      providerOrderId: data?.order_id || orderId,
      providerPaymentId: data?.cf_order_id ? String(data.cf_order_id) : undefined,
      amount: data?.order_amount !== undefined ? Number(data.order_amount) : undefined,
      currency: data?.order_currency || "INR",
      method: PAYMENT_METHODS.UPI,
      raw: data,
    };
  }

  async getPaymentStatus(orderId) {
    return this.getStatus(orderId);
  }

  async verifyPayment({ providerOrderId, expectedAmount }) {
    const statusInfo = await this.getStatus(providerOrderId);
    if (
      expectedAmount !== undefined &&
      statusInfo.amount !== undefined &&
      roundMoney(statusInfo.amount) !== roundMoney(expectedAmount)
    ) {
      throw new AppError("Cashfree payment amount mismatch.", 409, "PAYMENT_MISMATCH");
    }
    return { verified: statusInfo.status === PAYMENT_STATUSES.SUCCESS, ...statusInfo };
  }

  async refund({ providerOrderId, amount, reason, refundId }) {
    const safeAmount = roundMoney(amount);
    if (!Number.isFinite(safeAmount) || safeAmount < 1) {
      throw new AppError("Refund amount must be at least ₹1.00.", 400, "INVALID_REFUND_AMOUNT");
    }
    const cfRefundId = refundId || `ref_cf_${crypto.randomBytes(6).toString("hex")}`;
    const data = await this.#request(
      `/orders/${encodeURIComponent(providerOrderId)}/refunds`,
      {
        method: "POST",
        body: JSON.stringify({
          refund_amount: safeAmount,
          refund_id: cfRefundId,
          refund_note: reason || "Customer requested refund",
        }),
      },
    );
    const st = String(data?.refund_status || "").toUpperCase();
    return {
      providerRefundId: data?.cf_refund_id ? String(data.cf_refund_id) : cfRefundId,
      status: st === "SUCCESS" ? "SUCCESS" : st === "CANCELLED" ? "FAILED" : "PROCESSING",
      amount: data?.refund_amount !== undefined ? Number(data.refund_amount) : safeAmount,
      currency: data?.refund_currency || "INR",
      raw: data,
    };
  }

  async getRefundStatus(orderId, refundId) {
    const data = await this.#request(
      `/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`,
      { method: "GET" },
    );
    const st = String(data?.refund_status || "").toUpperCase();
    return {
      providerRefundId: data?.cf_refund_id ? String(data.cf_refund_id) : refundId,
      status: st === "SUCCESS" ? "SUCCESS" : st === "CANCELLED" ? "FAILED" : "PROCESSING",
      raw: data,
    };
  }

  /**
   * Cashfree PG 2025-01-01 webhook signature:
   * Base64(HMAC-SHA256(secretKey, x-webhook-timestamp + "." + rawBody))
   */
  async verifyWebhook(payloadBuffer, signature, timestamp = "") {
    const secret = this.webhookSecret;
    if (!secret) {
      throw new AppError(
        "Cashfree webhook secret is not configured.",
        503,
        "PROVIDER_WEBHOOK_SECRET_MISSING",
      );
    }

    const sig = String(signature || "").trim();
    const ts = String(timestamp || "").trim();
    if (!sig || !ts) {
      throw new AppError(
        "Missing Cashfree webhook signature or timestamp header.",
        401,
        "INVALID_WEBHOOK_SIGNATURE",
      );
    }

    const rawString = Buffer.isBuffer(payloadBuffer)
      ? payloadBuffer.toString("utf8")
      : String(payloadBuffer ?? "");

    const computed = crypto
      .createHmac("sha256", secret)
      .update(`${ts}.${rawString}`)
      .digest("base64");

    const sigBuf = Buffer.from(sig, "utf8");
    const compBuf = Buffer.from(computed, "utf8");
    if (sigBuf.length !== compBuf.length || !crypto.timingSafeEqual(sigBuf, compBuf)) {
      throw new AppError("Invalid Cashfree webhook signature.", 401, "INVALID_WEBHOOK_SIGNATURE");
    }

    let parsed;
    try {
      parsed = JSON.parse(rawString);
    } catch {
      throw new AppError("Invalid Cashfree webhook JSON.", 400, "INVALID_WEBHOOK_PAYLOAD");
    }

    const eventType = String(parsed?.type || "unknown");
    const order = parsed?.data?.order || {};
    const payment = parsed?.data?.payment || {};
    const refund = parsed?.data?.refund || {};

    let shaivikStatus = null;
    if (eventType === "PAYMENT_SUCCESS_WEBHOOK") shaivikStatus = PAYMENT_STATUSES.SUCCESS;
    else if (eventType === "PAYMENT_FAILED_WEBHOOK") shaivikStatus = PAYMENT_STATUSES.FAILED;
    else if (eventType === "PAYMENT_USER_DROPPED_WEBHOOK") shaivikStatus = PAYMENT_STATUSES.CANCELLED;
    else if (eventType === "REFUND_STATUS_WEBHOOK" && String(refund?.refund_status).toUpperCase() === "SUCCESS") {
      shaivikStatus = PAYMENT_STATUSES.REFUNDED;
    }

    return {
      eventId: `${eventType}:${payment?.cf_payment_id || refund?.cf_refund_id || order?.order_id || ts}`,
      eventType,
      shaivikStatus,
      providerOrderId: order?.order_id || refund?.order_id || undefined,
      providerPaymentId: payment?.cf_payment_id ? String(payment.cf_payment_id) : undefined,
      providerRefundId: refund?.cf_refund_id ? String(refund.cf_refund_id) : undefined,
      amount: payment?.payment_amount ?? order?.order_amount ?? refund?.refund_amount,
      currency: payment?.payment_currency || order?.order_currency || "INR",
      method: normalizePaymentMethod(payment?.payment_group || "UPI"),
      failureReason: payment?.payment_message || undefined,
      raw: parsed,
    };
  }
}
