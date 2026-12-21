import { AppError } from "../../../../common/errors/AppError.js";
import { PAYMENT_PROVIDERS } from "../../domain/constants/payment-statuses.js";
import { RazorpayUpiProvider, RAZORPAY_CAPABILITIES } from "./razorpay-upi.provider.js";
import { PhonePeUpiProvider, PHONEPE_CAPABILITIES } from "./phonepe-upi.provider.js";
import { CashfreeUpiProvider, CASHFREE_CAPABILITIES } from "./cashfree-upi.provider.js";
import { PaytmUpiProvider, PAYTM_CAPABILITIES } from "./paytm-upi.provider.js";

export const PROVIDER_CAPABILITIES_MAP = Object.freeze({
  [PAYMENT_PROVIDERS.RAZORPAY]: RAZORPAY_CAPABILITIES,
  [PAYMENT_PROVIDERS.PHONEPE_PG]: PHONEPE_CAPABILITIES,
  [PAYMENT_PROVIDERS.CASHFREE]: CASHFREE_CAPABILITIES,
  [PAYMENT_PROVIDERS.PAYTM_PG]: PAYTM_CAPABILITIES,
});

export function normalizeProviderName(provider) {
  const upper = String(provider || "").trim().toUpperCase();
  if (upper === "PHONEPE") return PAYMENT_PROVIDERS.PHONEPE_PG;
  if (upper === "PAYTM") return PAYMENT_PROVIDERS.PAYTM_PG;
  return upper;
}

export function getProviderDefaultCapabilities(provider) {
  const norm = normalizeProviderName(provider);
  return (
    PROVIDER_CAPABILITIES_MAP[norm] || {
      upiIntent: false,
      dynamicQr: false,
      refunds: false,
      partialRefunds: false,
      webhooks: false,
    }
  );
}

export function hasRequiredCredentials(provider, credentials = {}) {
  const norm = normalizeProviderName(provider);
  if (norm === PAYMENT_PROVIDERS.RAZORPAY) {
    return Boolean(credentials.keyId && credentials.keySecret);
  }
  if (norm === PAYMENT_PROVIDERS.PHONEPE_PG) {
    return Boolean(credentials.clientId && credentials.clientSecret);
  }
  if (norm === PAYMENT_PROVIDERS.CASHFREE) {
    return Boolean(credentials.clientId && credentials.clientSecret);
  }
  if (norm === PAYMENT_PROVIDERS.PAYTM_PG) {
    return Boolean(credentials.mid && credentials.merchantKey);
  }
  return false;
}

export class PaymentProviderFactory {
  create({ provider, credentials = {}, environment = "TEST", httpFetch } = {}) {
    const normalized = normalizeProviderName(provider);
    switch (normalized) {
      case PAYMENT_PROVIDERS.RAZORPAY:
        return new RazorpayUpiProvider({
          keyId: credentials.keyId,
          keySecret: credentials.keySecret,
          webhookSecret: credentials.webhookSecret,
        });
      case PAYMENT_PROVIDERS.PHONEPE_PG:
        return new PhonePeUpiProvider({
          clientId: credentials.clientId || credentials.keyId,
          clientSecret: credentials.clientSecret || credentials.keySecret,
          clientVersion: credentials.clientVersion || "1",
          webhookUsername: credentials.webhookUsername || "",
          webhookPassword: credentials.webhookPassword || credentials.webhookSecret || "",
          environment,
          ...(httpFetch ? { httpFetch } : {}),
        });
      case PAYMENT_PROVIDERS.CASHFREE:
        return new CashfreeUpiProvider({
          clientId: credentials.clientId || credentials.keyId,
          clientSecret: credentials.clientSecret || credentials.keySecret,
          webhookSecret: credentials.webhookSecret || credentials.clientSecret || credentials.keySecret,
          environment,
          ...(httpFetch ? { httpFetch } : {}),
        });
      case PAYMENT_PROVIDERS.PAYTM_PG:
        return new PaytmUpiProvider({
          mid: credentials.mid || credentials.keyId,
          merchantKey: credentials.merchantKey || credentials.keySecret,
          websiteName: credentials.websiteName || (environment === "LIVE" ? "DEFAULT" : "WEBSTAGING"),
          callbackUrl: credentials.callbackUrl || "",
          environment,
          ...(httpFetch ? { httpFetch } : {}),
        });
      default:
        throw new AppError(
          `Unsupported payment provider: ${normalized || "unknown"}.`,
          400,
          "UNSUPPORTED_PROVIDER",
        );
    }
  }
}
