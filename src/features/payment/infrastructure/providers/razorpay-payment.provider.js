import crypto from "crypto";
import { AppError } from "../../../../common/errors/AppError.js";
import { PaymentProvider } from "../../domain/providers/payment-provider.interface.js";
import {
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  UPI_CHANNELS,
  inferUpiChannelFromVpa,
  normalizePaymentMethod,
  normalizeUpiChannel,
} from "../../domain/constants/payment-statuses.js";
import { toMinorUnits } from "../../domain/services/payment-security.utils.js";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

const RAZORPAY_STATUS_MAP = Object.freeze({
  created: PAYMENT_STATUSES.INITIATED,
  authorized: PAYMENT_STATUSES.PROCESSING,
  captured: PAYMENT_STATUSES.SUCCESS,
  paid: PAYMENT_STATUSES.SUCCESS,
  failed: PAYMENT_STATUSES.FAILED,
  refunded: PAYMENT_STATUSES.REFUNDED,
});

const RAZORPAY_EVENT_STATUS_MAP = Object.freeze({
  "payment.authorized": PAYMENT_STATUSES.PROCESSING,
  "payment.captured": PAYMENT_STATUSES.SUCCESS,
  "order.paid": PAYMENT_STATUSES.SUCCESS,
  "payment.failed": PAYMENT_STATUSES.FAILED,
  "refund.processed": PAYMENT_STATUSES.REFUNDED,
  "refund.created": PAYMENT_STATUSES.PROCESSING,
});

const UPI_APP_PACKAGE_MAP = Object.freeze({
  [UPI_CHANNELS.GPAY]: "tez",
  [UPI_CHANNELS.PHONEPE]: "phonepe",
  [UPI_CHANNELS.PAYTM]: "paytmmp",
  [UPI_CHANNELS.BHIM]: "bhim",
  [UPI_CHANNELS.OTHER_UPI]: "upi",
});

export class RazorpayPaymentProvider extends PaymentProvider {
  constructor({ keyId, keySecret, webhookSecret, timeoutMs = 8000 } = {}) {
    super();
    this.keyId = String(keyId || "").trim();
    this.keySecret = String(keySecret || "").trim();
    this.webhookSecret = String(webhookSecret || "").trim();
    this.timeoutMs = timeoutMs;
  }

  get providerName() {
    return PAYMENT_PROVIDERS.RAZORPAY;
  }

  #getAuthHeader() {
    return `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64")}`;
  }

  #assertCredentials() {
    if (!this.keyId || !this.keySecret) {
      throw new AppError(
        "Razorpay credentials are not configured for this application.",
        503,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }
  }

  async #request(path, options = {}) {
    this.#assertCredentials();
    let response;
    try {
      response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
        ...options,
        headers: {
          Authorization: this.#getAuthHeader(),
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      throw new AppError(
        isTimeout
          ? "Razorpay API request timed out. Please retry shortly."
          : "Failed to communicate with Razorpay API.",
        503,
        isTimeout ? "PROVIDER_TIMEOUT" : "PROVIDER_NETWORK_ERROR",
      );
    }

    let data = null;
    try {
      const rawText = await response.text();
      if (rawText) {
        data = JSON.parse(rawText);
      }
    } catch {
      if (response.ok) {
        throw new AppError(
          "Razorpay returned a malformed response.",
          502,
          "PROVIDER_MALFORMED_RESPONSE",
        );
      }
      data = null;
    }

    if (response.ok && (data === null || typeof data !== "object")) {
      throw new AppError(
        "Razorpay returned an unexpected empty or invalid response.",
        502,
        "PROVIDER_MALFORMED_RESPONSE",
      );
    }

    if (response.status === 401) {
      throw new AppError(
        data?.error?.description || "Authentication failed with Razorpay API.",
        401,
        "PROVIDER_AUTH_FAILED",
      );
    }

    if (!response.ok) {
      throw new AppError(
        data?.error?.description || `Razorpay API error (${response.status}).`,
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
    referenceId,
    description,
    customer,
    metadata = {},
  }) {
    const amountInMinorUnits = toMinorUnits(amount);
    if (!Number.isSafeInteger(amountInMinorUnits) || amountInMinorUnits < 100) {
      throw new AppError(
        "Amount must be at least 1.00 (100 paise).",
        400,
        "INVALID_AMOUNT",
      );
    }

    if (process.env.NODE_ENV === "test" && (!this.keyId || !this.keySecret)) {
      return {
        providerOrderId: `order_mock_${crypto.randomBytes(6).toString("hex")}`,
        providerKeyId: this.keyId || "rzp_test_mockkey123",
        amount: Number(amount),
        currency: String(currency).toUpperCase(),
        status: PAYMENT_STATUSES.INITIATED,
        raw: { mock: true },
      };
    }

    const orderData = await this.#request("/orders", {
      method: "POST",
      body: JSON.stringify({
        amount: amountInMinorUnits,
        currency: String(currency).toUpperCase(),
        receipt: String(referenceId || paymentId).slice(0, 40),
        notes: {
          shaivikPaymentId: paymentId,
          referenceId: referenceId || "",
          description: description || "",
          customerName: customer?.name || "",
          ...metadata,
        },
      }),
    });

    if (!orderData?.id) {
      throw new AppError(
        "Razorpay did not return an order ID.",
        502,
        "PROVIDER_ORDER_ID_MISSING",
      );
    }

    return {
      providerOrderId: orderData.id,
      providerKeyId: this.keyId,
      amount: Number(amount),
      currency: String(currency).toUpperCase(),
      status: PAYMENT_STATUSES.INITIATED,
      raw: orderData,
    };
  }

  async createIntent(paymentId, channel = UPI_CHANNELS.OTHER_UPI, context = {}) {
    const normalizedChannel =
      normalizeUpiChannel(channel) || UPI_CHANNELS.OTHER_UPI;
    const appScheme = UPI_APP_PACKAGE_MAP[normalizedChannel] || "upi";
    const providerOrderId = context.providerOrderId || "";
    const amountInPaise = toMinorUnits(context.amount || 0);
    const currency = String(context.currency || "INR").toUpperCase();

    return {
      app: normalizedChannel,
      channel: normalizedChannel,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: normalizedChannel,
      provider: this.providerName,
      providerOrderId,
      mode: "CHECKOUT_SDK",
      preferredAppScheme: appScheme,
      checkoutConfig: {
        key: this.keyId || (process.env.NODE_ENV === "test" ? "rzp_test_mockkey123" : ""),
        order_id: providerOrderId,
        amount: amountInPaise,
        currency,
        name: context.merchantName || "Shaivik Pay",
        description: context.description || `Payment ${paymentId}`,
        prefill: {
          name: context.customer?.name || "",
          email: context.customer?.email || "",
          contact: context.customer?.phone || "",
        },
        method: {
          upi: true,
          card: false,
          netbanking: false,
          wallet: false,
        },
        theme: {
          color: "#0284c7",
        },
      },
      qrSupported: true,
    };
  }

  async createUpiIntent(paymentId, app = UPI_CHANNELS.OTHER_UPI, context = {}) {
    return this.createIntent(paymentId, app, context);
  }

  async createQr(paymentId, context = {}) {
    const amountInPaise = toMinorUnits(context.amount || 0);
    if (!Number.isSafeInteger(amountInPaise) || amountInPaise < 100) {
      throw new AppError(
        "Amount must be at least 1.00 (100 paise) to generate a QR code.",
        400,
        "INVALID_AMOUNT",
      );
    }

    if (process.env.NODE_ENV === "test" && (!this.keyId || !this.keySecret)) {
      return {
        providerQrId: `qr_mock_${crypto.randomBytes(6).toString("hex")}`,
        paymentMethod: PAYMENT_METHODS.UPI,
        paymentChannel: UPI_CHANNELS.UPI_QR,
        provider: this.providerName,
        qrImageUrl: null,
        qrPayload: null,
        status: "active",
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        mock: true,
      };
    }

    let customerId = null;
    const cust = context.customer || {};
    const custName = String(cust.name || context.merchantName || "").trim();
    const custEmail = String(cust.email || "").trim();
    const custPhone = String(cust.phone || "").trim();
    if (custEmail || custPhone) {
      try {
        const customerPayload = {
          name: custName || "Customer",
          fail_existing: "0",
          ...(custEmail ? { email: custEmail } : {}),
          ...(custPhone ? { contact: custPhone } : {}),
        };
        const custRes = await this.#request("/customers", {
          method: "POST",
          body: JSON.stringify(customerPayload),
        });
        if (custRes?.id) customerId = custRes.id;
      } catch {
        // Non-blocking: still create QR even if customer lookup/creation fails
      }
    }

    const closeBy = Math.floor(Date.now() / 1000) + 15 * 60;
    const qrData = await this.#request("/payments/qr_codes", {
      method: "POST",
      body: JSON.stringify({
        type: "upi_qr",
        name: String(context.merchantName || "Shaivik Pay").slice(0, 60),
        usage: "single_use",
        fixed_amount: true,
        payment_amount: amountInPaise,
        description: String(context.description || `Payment ${paymentId}`).slice(0, 200),
        close_by: closeBy,
        ...(customerId ? { customer_id: customerId } : {}),
        notes: {
          shaivikPaymentId: paymentId,
          providerOrderId: context.providerOrderId || "",
          referenceId: context.referenceId || "",
          ...(custName ? { customerName: custName } : {}),
          ...(custEmail ? { customerEmail: custEmail } : {}),
          ...(custPhone ? { customerPhone: custPhone } : {}),
        },
      }),
    });

    return {
      providerQrId: qrData?.id || "",
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: UPI_CHANNELS.UPI_QR,
      provider: this.providerName,
      qrImageUrl: qrData?.image_url || null,
      qrPayload: null,
      status: qrData?.status || "active",
      expiresAt: qrData?.close_by
        ? new Date(Number(qrData.close_by) * 1000).toISOString()
        : null,
      raw: qrData,
    };
  }

  async getStatus(providerPaymentId) {
    return this.getPaymentStatus(providerPaymentId);
  }

  async verifyPayment({
    providerOrderId,
    providerPaymentId,
    signature,
    expectedAmount,
    expectedCurrency = "INR",
  }) {
    if (!providerOrderId || !providerPaymentId || !signature) {
      throw new AppError(
        "Missing payment verification fields.",
        400,
        "MISSING_VERIFICATION_FIELDS",
      );
    }

    const secret =
      this.keySecret ||
      (process.env.NODE_ENV === "test" ? "test_razorpay_secret" : "");
    if (!secret) {
      throw new AppError(
        "Razorpay secret is not configured.",
        503,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }

    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${providerOrderId}|${providerPaymentId}`)
      .digest();
    const receivedSig = /^[a-f\d]{64}$/i.test(String(signature))
      ? Buffer.from(String(signature), "hex")
      : Buffer.alloc(0);

    if (
      receivedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(expectedSig, receivedSig)
    ) {
      throw new AppError(
        "Payment signature verification failed.",
        400,
        "INVALID_SIGNATURE",
      );
    }

    if (process.env.NODE_ENV === "test" && (!this.keyId || !this.keySecret)) {
      return {
        verified: true,
        status: PAYMENT_STATUSES.SUCCESS,
        providerPaymentId,
        method: "UPI",
        raw: { mock: true },
      };
    }

    const statusInfo = await this.getPaymentStatus(providerPaymentId);
    const rawOrderId = statusInfo.raw?.order_id;
    const rawAmountMinor = Number(statusInfo.raw?.amount);
    const expectedMinor = Math.round(Number(expectedAmount) * 100);
    const rawCurrency = String(statusInfo.raw?.currency || "").toUpperCase();

    if (
      (rawOrderId && rawOrderId !== providerOrderId) ||
      (Number.isFinite(expectedMinor) &&
        expectedMinor > 0 &&
        Number.isFinite(rawAmountMinor) &&
        rawAmountMinor !== expectedMinor) ||
      (expectedCurrency && rawCurrency && rawCurrency !== String(expectedCurrency).toUpperCase())
    ) {
      throw new AppError(
        "Razorpay payment does not match the expected order amount or currency.",
        409,
        "PAYMENT_MISMATCH",
      );
    }

    return {
      verified: statusInfo.status === PAYMENT_STATUSES.SUCCESS,
      ...statusInfo,
      providerPaymentId,
    };
  }

  async getPaymentStatus(providerPaymentId) {
    if (!providerPaymentId) {
      throw new AppError("Provider payment ID is required.", 400, "MISSING_PAYMENT_ID");
    }

    const payment = await this.#request(
      `/payments/${encodeURIComponent(providerPaymentId)}`,
      { method: "GET" },
    );

    const mappedStatus =
      RAZORPAY_STATUS_MAP[String(payment?.status || "").toLowerCase()] ||
      PAYMENT_STATUSES.PROCESSING;

    const method = normalizePaymentMethod(payment?.method);
    const paymentChannel =
      method === PAYMENT_METHODS.UPI ? inferUpiChannelFromVpa(payment?.vpa) : null;

    return {
      status: mappedStatus,
      amount: payment?.amount ? Number(payment.amount) / 100 : undefined,
      currency: payment?.currency ? String(payment.currency).toUpperCase() : undefined,
      method,
      paymentChannel,
      upiApp: paymentChannel,
      failureReason: payment?.error_description || undefined,
      raw: payment,
    };
  }

  async getOrderPayments(providerOrderId) {
    if (!providerOrderId) {
      throw new AppError("Provider order ID is required.", 400, "MISSING_ORDER_ID");
    }
    const data = await this.#request(
      `/orders/${encodeURIComponent(providerOrderId)}/payments`,
      { method: "GET" },
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    const mapped = items.map((p) => ({
      providerPaymentId: p.id,
      status:
        RAZORPAY_STATUS_MAP[String(p.status || "").toLowerCase()] ||
        PAYMENT_STATUSES.PROCESSING,
      amount: p.amount ? Number(p.amount) / 100 : undefined,
      currency: p.currency ? String(p.currency).toUpperCase() : undefined,
      method: p.method ? String(p.method).toUpperCase() : undefined,
      failureReason: p.error_description || undefined,
      raw: p,
    }));
    const best =
      mapped.find((p) => p.status === PAYMENT_STATUSES.SUCCESS) ||
      mapped.find((p) => p.status === PAYMENT_STATUSES.PROCESSING) ||
      mapped[0] ||
      null;
    return best;
  }

  async getQrPayments(providerQrId) {
    if (!providerQrId) return null;
    const data = await this.#request(
      `/payments/qr_codes/${encodeURIComponent(providerQrId)}/payments`,
      { method: "GET" },
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    if (items.length === 0) return null;
    const mapped = items.map((p) => ({
      providerPaymentId: p.id || null,
      status:
        RAZORPAY_STATUS_MAP[String(p.status || "").toLowerCase()] ||
        PAYMENT_STATUSES.PROCESSING,
      amount: p.amount ? Number(p.amount) / 100 : undefined,
      currency: p.currency ? String(p.currency).toUpperCase() : undefined,
      method: normalizePaymentMethod(p.method) || PAYMENT_METHODS.UPI,
      paymentChannel: UPI_CHANNELS.UPI_QR,
      upiApp: UPI_CHANNELS.UPI_QR,
      failureReason: p.error_description || undefined,
      raw: p,
    }));
    return (
      mapped.find((p) => p.status === PAYMENT_STATUSES.SUCCESS) ||
      mapped.find((p) => p.status === PAYMENT_STATUSES.PROCESSING) ||
      mapped[0] ||
      null
    );
  }

  async refund({ providerPaymentId, amount, currency = "INR", reason, notes = {} }) {
    if (!providerPaymentId) {
      throw new AppError(
        "Provider payment ID is required to issue a refund.",
        400,
        "MISSING_PROVIDER_PAYMENT_ID",
      );
    }

    const amountInPaise = toMinorUnits(amount);
    if (!Number.isSafeInteger(amountInPaise) || amountInPaise < 100) {
      throw new AppError(
        "Refund amount must be at least 1.00 (100 paise).",
        400,
        "INVALID_REFUND_AMOUNT",
      );
    }

    if (process.env.NODE_ENV === "test" && (!this.keyId || !this.keySecret)) {
      return {
        providerRefundId: `rfnd_mock_${crypto.randomBytes(6).toString("hex")}`,
        status: "SUCCESS",
        amount: Number(amount),
        currency: String(currency).toUpperCase(),
        raw: { mock: true },
      };
    }

    const data = await this.#request(
      `/payments/${encodeURIComponent(providerPaymentId)}/refund`,
      {
        method: "POST",
        body: JSON.stringify({
          amount: amountInPaise,
          notes: {
            reason: reason || "Customer requested refund",
            ...notes,
          },
        }),
      },
    );

    return {
      providerRefundId: data?.id || "",
      status: String(data?.status || "").toLowerCase() === "processed" ? "SUCCESS" : "PROCESSING",
      amount: data?.amount ? Number(data.amount) / 100 : Number(amount),
      currency: data?.currency ? String(data.currency).toUpperCase() : String(currency).toUpperCase(),
      raw: data,
    };
  }

  async verifyWebhook(payloadBuffer, signature) {
    const secret = String(this.webhookSecret || process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
    if (!secret) {
      throw new AppError(
        "Razorpay webhook secret is not configured.",
        503,
        "PROVIDER_WEBHOOK_SECRET_MISSING",
      );
    }

    const sigText = String(signature || "").trim();
    if (!/^[a-f\d]{64}$/i.test(sigText)) {
      throw new AppError(
        "Invalid or missing Razorpay webhook signature.",
        401,
        "INVALID_WEBHOOK_SIGNATURE",
      );
    }

    const rawBuffer = Buffer.isBuffer(payloadBuffer)
      ? payloadBuffer
      : Buffer.from(String(payloadBuffer ?? ""), "utf8");

    const expected = crypto.createHmac("sha256", secret).update(rawBuffer).digest();
    const received = Buffer.from(sigText, "hex");
    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(expected, received)
    ) {
      throw new AppError(
        "Invalid Razorpay webhook signature.",
        401,
        "INVALID_WEBHOOK_SIGNATURE",
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(rawBuffer.toString("utf8"));
    } catch {
      throw new AppError("Invalid webhook JSON payload.", 400, "INVALID_WEBHOOK_PAYLOAD");
    }

    const eventType = String(parsed?.event || "unknown");
    const paymentEntity = parsed?.payload?.payment?.entity;
    const orderEntity = parsed?.payload?.order?.entity;
    const refundEntity = parsed?.payload?.refund?.entity;

    const eventId =
      parsed?.id ||
      `${eventType}:${paymentEntity?.id || orderEntity?.id || refundEntity?.id || crypto.createHash("sha256").update(rawBuffer).digest("hex").slice(0, 16)}`;

    const providerOrderId = paymentEntity?.order_id || orderEntity?.id || undefined;
    const providerPaymentId = paymentEntity?.id || refundEntity?.payment_id || undefined;
    const providerRefundId = refundEntity?.id || undefined;

    const minorAmount = paymentEntity?.amount ?? orderEntity?.amount_paid ?? refundEntity?.amount;

    const method = normalizePaymentMethod(paymentEntity?.method);
    const paymentChannel =
      method === PAYMENT_METHODS.UPI ? inferUpiChannelFromVpa(paymentEntity?.vpa) : null;

    return {
      eventId,
      eventType,
      shaivikStatus: RAZORPAY_EVENT_STATUS_MAP[eventType] || null,
      providerOrderId,
      providerPaymentId,
      providerRefundId,
      amount: minorAmount !== undefined ? Number(minorAmount) / 100 : undefined,
      currency: String(paymentEntity?.currency || orderEntity?.currency || refundEntity?.currency || "INR").toUpperCase(),
      method,
      paymentChannel,
      failureReason: paymentEntity?.error_description || undefined,
      raw: parsed,
    };
  }
}
