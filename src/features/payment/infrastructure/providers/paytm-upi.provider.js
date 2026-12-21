import crypto from "node:crypto";
import { AppError } from "../../../../common/errors/AppError.js";
import { UpiPaymentProvider } from "../../domain/providers/upi-payment-provider.interface.js";
import {
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  normalizeUpiChannel,
} from "../../domain/constants/payment-statuses.js";
import { roundMoney } from "../../domain/services/payment-security.utils.js";

export const PAYTM_CAPABILITIES = Object.freeze({
  upiIntent: true,
  dynamicQr: false,
  refunds: true,
  partialRefunds: true,
  webhooks: true,
});

const PAYTM_IV = "@@@@&&&&####$$$$";

const PAYTM_STATUS_MAP = Object.freeze({
  TXN_SUCCESS: PAYMENT_STATUSES.SUCCESS,
  PENDING: PAYMENT_STATUSES.PROCESSING,
  TXN_FAILURE: PAYMENT_STATUSES.FAILED,
});

function normalizeAesKey(key) {
  const buf = Buffer.from(String(key || ""), "utf8");
  if (buf.length === 16 || buf.length === 24 || buf.length === 32) return buf;
  return crypto.createHash("sha256").update(buf).digest().subarray(0, 16);
}

export function generatePaytmChecksum(bodyString, merchantKey, salt = null) {
  const usedSalt = salt || crypto.randomBytes(2).toString("hex");
  const hash = crypto
    .createHash("sha256")
    .update(`${bodyString}|${usedSalt}`)
    .digest("hex");
  const alg =
    normalizeAesKey(merchantKey).length === 32
      ? "aes-256-cbc"
      : normalizeAesKey(merchantKey).length === 24
        ? "aes-192-cbc"
        : "aes-128-cbc";
  const cipher = crypto.createCipheriv(alg, normalizeAesKey(merchantKey), Buffer.from(PAYTM_IV, "utf8"));
  let encrypted = cipher.update(`${hash}${usedSalt}`, "utf8", "base64");
  encrypted += cipher.final("base64");
  return encrypted;
}

export function verifyPaytmChecksum(bodyString, merchantKey, checksum) {
  if (!checksum || !merchantKey) return false;
  try {
    const keyBuf = normalizeAesKey(merchantKey);
    const alg = keyBuf.length === 32 ? "aes-256-cbc" : keyBuf.length === 24 ? "aes-192-cbc" : "aes-128-cbc";
    const decipher = crypto.createDecipheriv(alg, keyBuf, Buffer.from(PAYTM_IV, "utf8"));
    let decrypted = decipher.update(String(checksum), "base64", "utf8");
    decrypted += decipher.final("utf8");
    const salt = decrypted.slice(-4);
    const expected = crypto
      .createHash("sha256")
      .update(`${bodyString}|${salt}`)
      .digest("hex");
    const actual = decrypted.slice(0, -4);
    const aBuf = Buffer.from(actual, "utf8");
    const eBuf = Buffer.from(expected, "utf8");
    return aBuf.length === eBuf.length && crypto.timingSafeEqual(aBuf, eBuf);
  } catch {
    return false;
  }
}

/**
 * Official Paytm Payment Gateway (PG) API adapter.
 * Staging:    https://securestage.paytmpayments.com
 * Production: https://secure.paytmpayments.com
 */
export class PaytmUpiProvider extends UpiPaymentProvider {
  constructor({
    mid,
    merchantKey,
    websiteName = "WEBSTAGING",
    callbackUrl = "",
    environment = "TEST",
    timeoutMs = 8000,
    httpFetch = globalThis.fetch,
  } = {}) {
    super();
    this.mid = String(mid || "").trim();
    this.merchantKey = String(merchantKey || "").trim();
    this.websiteName = String(
      websiteName || (environment === "LIVE" ? "DEFAULT" : "WEBSTAGING"),
    ).trim();
    this.callbackUrl = String(callbackUrl || "").trim();
    this.environment = String(environment || "TEST").toUpperCase() === "LIVE" ? "LIVE" : "TEST";
    this.baseUrl =
      this.environment === "LIVE"
        ? "https://secure.paytmpayments.com"
        : "https://securestage.paytmpayments.com";
    this.timeoutMs = timeoutMs;
    this.httpFetch = httpFetch;
  }

  get providerName() {
    return PAYMENT_PROVIDERS.PAYTM_PG;
  }

  get capabilities() {
    return PAYTM_CAPABILITIES;
  }

  #assertCredentials() {
    if (!this.mid || !this.merchantKey) {
      throw new AppError(
        "Paytm PG credentials (mid, merchantKey) are not configured.",
        503,
        "PROVIDER_CREDENTIALS_MISSING",
      );
    }
  }

  async #signedPost(path, bodyPayload) {
    this.#assertCredentials();
    const bodyString = JSON.stringify(bodyPayload);
    const signature = generatePaytmChecksum(bodyString, this.merchantKey);

    let response;
    try {
      response = await this.httpFetch(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          head: { signature, channelId: "WEB" },
          body: bodyPayload,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      throw new AppError(
        isTimeout ? "Paytm PG request timed out." : "Failed to connect to Paytm PG API.",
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
        throw new AppError("Paytm PG returned malformed JSON.", 502, "PROVIDER_MALFORMED_RESPONSE");
      }
      data = null;
    }

    if (!response.ok) {
      throw new AppError(
        data?.body?.resultInfo?.resultMsg || `Paytm PG API error (${response.status}).`,
        response.status >= 500 ? 502 : 400,
        "PROVIDER_API_ERROR",
      );
    }
    return data;
  }

  async createPayment({ paymentId, amount, currency = "INR", customer = {} }) {
    const safeAmount = roundMoney(amount);
    const bodyPayload = {
      requestType: "Payment",
      mid: this.mid,
      websiteName: this.websiteName,
      orderId: paymentId,
      ...(this.callbackUrl ? { callbackUrl: this.callbackUrl } : {}),
      txnAmount: {
        value: safeAmount.toFixed(2),
        currency: String(currency).toUpperCase(),
      },
      userInfo: {
        custId: String(customer.phone || customer.email || paymentId).slice(0, 64),
      },
    };

    const data = await this.#signedPost(
      `/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(this.mid)}&orderId=${encodeURIComponent(paymentId)}`,
      bodyPayload,
    );

    const txnToken = data?.body?.txnToken || null;
    if (!txnToken) {
      throw new AppError(
        data?.body?.resultInfo?.resultMsg || "Paytm did not return a txnToken.",
        502,
        "PROVIDER_API_ERROR",
      );
    }

    return {
      providerOrderId: paymentId,
      providerReference: txnToken,
      txnToken,
      amount: safeAmount,
      currency: String(currency).toUpperCase(),
      status: PAYMENT_STATUSES.INITIATED,
      raw: data,
    };
  }

  async createIntent(paymentId, channel = "OTHER_UPI", context = {}) {
    const normalizedChannel = normalizeUpiChannel(channel) || "OTHER_UPI";
    const txnToken = context.txnToken || context.providerReference;
    if (!txnToken) {
      return {
        channel: normalizedChannel,
        app: normalizedChannel,
        paymentMethod: PAYMENT_METHODS.UPI,
        paymentChannel: normalizedChannel,
        provider: this.providerName,
        providerOrderId: context.providerOrderId || paymentId,
        mode: "SESSION_REQUIRED",
        qrSupported: false,
      };
    }

    const data = await this.#signedPost(
      `/theia/api/v1/processTransaction?mid=${encodeURIComponent(this.mid)}&orderId=${encodeURIComponent(paymentId)}`,
      {
        requestType: "NATIVE",
        mid: this.mid,
        orderId: paymentId,
        paymentMode: "UPI_INTENT",
        subPaymentMode: "UPI_INTENT",
        txnToken,
      },
    );

    return {
      channel: normalizedChannel,
      app: normalizedChannel,
      paymentMethod: PAYMENT_METHODS.UPI,
      paymentChannel: normalizedChannel,
      provider: this.providerName,
      providerOrderId: paymentId,
      mode: "DEEP_LINK",
      intentUrl: data?.body?.deepLinkInfo?.deepLink || null,
      qrSupported: false,
      raw: data,
    };
  }

  async createUpiIntent(paymentId, app, context) {
    return this.createIntent(paymentId, app, context);
  }

  async createQr() {
    throw new AppError(
      "Dynamic UPI QR is not enabled on Paytm PG native intent adapter.",
      501,
      "UPI_QR_NOT_SUPPORTED",
    );
  }

  async getStatus(orderId) {
    const data = await this.#signedPost("/v3/order/status", {
      mid: this.mid,
      orderId,
    });
    const statusCode = String(data?.body?.resultInfo?.resultStatus || "").toUpperCase();
    return {
      status: PAYTM_STATUS_MAP[statusCode] || PAYMENT_STATUSES.PROCESSING,
      providerOrderId: data?.body?.orderId || orderId,
      providerPaymentId: data?.body?.txnId || undefined,
      amount: data?.body?.txnAmount ? Number(data.body.txnAmount) : undefined,
      currency: "INR",
      method: PAYMENT_METHODS.UPI,
      failureReason:
        statusCode === "TXN_FAILURE" ? data?.body?.resultInfo?.resultMsg : undefined,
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
      throw new AppError("Paytm payment amount mismatch.", 409, "PAYMENT_MISMATCH");
    }
    return { verified: statusInfo.status === PAYMENT_STATUSES.SUCCESS, ...statusInfo };
  }

  async refund({ providerOrderId, providerPaymentId, amount, refundId }) {
    const safeAmount = roundMoney(amount);
    const refId = refundId || `ref_pt_${crypto.randomBytes(6).toString("hex")}`;
    const data = await this.#signedPost("/refund/api/v1/payment/refund", {
      mid: this.mid,
      orderId: providerOrderId,
      refId,
      txnId: providerPaymentId,
      refundAmount: safeAmount.toFixed(2),
    });
    const status = String(data?.body?.resultInfo?.resultStatus || "").toUpperCase();
    return {
      providerRefundId: data?.body?.refundId || refId,
      status: status === "TXN_SUCCESS" ? "SUCCESS" : status === "TXN_FAILURE" ? "FAILED" : "PROCESSING",
      amount: safeAmount,
      currency: "INR",
      raw: data,
    };
  }

  async getRefundStatus(orderId, refId) {
    const data = await this.#signedPost("/refund/api/v1/payment/refundStatus", {
      mid: this.mid,
      orderId,
      refId,
    });
    const status = String(data?.body?.resultInfo?.resultStatus || "").toUpperCase();
    return {
      providerRefundId: data?.body?.refundId || refId,
      status: status === "TXN_SUCCESS" ? "SUCCESS" : status === "TXN_FAILURE" ? "FAILED" : "PROCESSING",
      raw: data,
    };
  }

  async verifyWebhook(payloadBuffer, checksumHeader) {
    if (!this.merchantKey) {
      throw new AppError(
        "Paytm merchantKey is not configured.",
        503,
        "PROVIDER_WEBHOOK_SECRET_MISSING",
      );
    }

    const rawString = Buffer.isBuffer(payloadBuffer)
      ? payloadBuffer.toString("utf8")
      : String(payloadBuffer ?? "");

    let parsed;
    try {
      parsed = JSON.parse(rawString);
    } catch {
      throw new AppError("Invalid Paytm webhook JSON.", 400, "INVALID_WEBHOOK_PAYLOAD");
    }

    const bodyObj = parsed?.body || parsed;
    const receivedSig =
      checksumHeader || parsed?.head?.signature || parsed?.CHECKSUMHASH || "";
    const bodyString = parsed?.body ? JSON.stringify(parsed.body) : rawString;

    if (!verifyPaytmChecksum(bodyString, this.merchantKey, receivedSig)) {
      throw new AppError("Invalid Paytm webhook checksum.", 401, "INVALID_WEBHOOK_SIGNATURE");
    }

    const status = String(bodyObj?.resultInfo?.resultStatus || bodyObj?.STATUS || "").toUpperCase();
    const orderId = bodyObj?.orderId || bodyObj?.ORDERID;
    const txnId = bodyObj?.txnId || bodyObj?.TXNID;

    return {
      eventId: `paytm:${orderId || txnId || crypto.createHash("sha256").update(rawString).digest("hex").slice(0, 16)}:${status}`,
      eventType: `paytm.${status.toLowerCase()}`,
      shaivikStatus: PAYTM_STATUS_MAP[status] || null,
      providerOrderId: orderId,
      providerPaymentId: txnId,
      amount: bodyObj?.txnAmount !== undefined ? Number(bodyObj.txnAmount) : undefined,
      currency: "INR",
      method: PAYMENT_METHODS.UPI,
      failureReason: bodyObj?.resultInfo?.resultMsg || bodyObj?.RESPMSG || undefined,
      raw: parsed,
    };
  }
}
