export const PAYMENT_STATUSES = Object.freeze({
  CREATED: "CREATED",
  INITIATED: "INITIATED",
  PROCESSING: "PROCESSING",
  SUCCESS: "SUCCESS",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED",
  PARTIALLY_REFUNDED: "PARTIALLY_REFUNDED",
  REFUNDED: "REFUNDED",
});

export const PAYMENT_PROVIDERS = Object.freeze({
  RAZORPAY: "RAZORPAY",
  CASHFREE: "CASHFREE",
  PHONEPE_PG: "PHONEPE_PG",
  PAYTM_PG: "PAYTM_PG",
  // Legacy aliases kept for backward compatibility
  PHONEPE: "PHONEPE_PG",
  PAYTM: "PAYTM_PG",
});

export const PAYMENT_ENVIRONMENTS = Object.freeze({
  TEST: "TEST",
  LIVE: "LIVE",
});

export const PAYMENT_METHODS = Object.freeze({
  UPI: "UPI",
  CARD: "CARD",
  NET_BANKING: "NET_BANKING",
  WALLET: "WALLET",
});

export const UPI_CHANNELS = Object.freeze({
  GPAY: "GPAY",
  PHONEPE: "PHONEPE",
  PAYTM: "PAYTM",
  BHIM: "BHIM",
  OTHER_UPI: "OTHER_UPI",
  UPI_QR: "UPI_QR",
});

// Backward-compatible alias (maps legacy OTHER -> OTHER_UPI during normalization)
export const UPI_APPS = Object.freeze({
  GPAY: "GPAY",
  PHONEPE: "PHONEPE",
  PAYTM: "PAYTM",
  BHIM: "BHIM",
  OTHER_UPI: "OTHER_UPI",
  UPI_QR: "UPI_QR",
  OTHER: "OTHER_UPI",
});

export const WEBHOOK_DELIVERY_STATUSES = Object.freeze({
  PENDING: "PENDING",
  DELIVERED: "DELIVERED",
  FAILED: "FAILED",
});

export const REFUND_STATUSES = Object.freeze({
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  SUCCESS: "SUCCESS",
  FAILED: "FAILED",
});

export const SUPPORTED_CURRENCIES = Object.freeze(["INR", "USD", "EUR", "GBP", "AED"]);

export const MAX_CLIENT_WEBHOOK_ATTEMPTS = 5;

export function normalizePaymentMethod(value) {
  const s = String(value || "").trim().toUpperCase();
  if (!s) return null;
  if (s === "NETBANKING" || s === "NET_BANKING") return PAYMENT_METHODS.NET_BANKING;
  if (s === "UPI") return PAYMENT_METHODS.UPI;
  if (s === "CARD") return PAYMENT_METHODS.CARD;
  if (s === "WALLET") return PAYMENT_METHODS.WALLET;
  return s;
}

export function normalizeUpiChannel(value) {
  const s = String(value || "").trim().toUpperCase();
  if (!s) return null;
  if (s === "OTHER" || s === "OTHER_UPI") return UPI_CHANNELS.OTHER_UPI;
  if (s === "GPAY" || s === "GOOGLE_PAY" || s === "GOOGLEPAY") return UPI_CHANNELS.GPAY;
  if (s === "PHONEPE") return UPI_CHANNELS.PHONEPE;
  if (s === "PAYTM") return UPI_CHANNELS.PAYTM;
  if (s === "BHIM") return UPI_CHANNELS.BHIM;
  if (s === "UPI_QR" || s === "QR") return UPI_CHANNELS.UPI_QR;
  return null;
}

export function inferUpiChannelFromVpa(vpa) {
  if (!vpa) return UPI_CHANNELS.OTHER_UPI;
  const lower = String(vpa).toLowerCase();
  if (/@(okaxis|okhdfcbank|okicici|oksbi)$/.test(lower)) return UPI_CHANNELS.GPAY;
  if (/@(ybl|ibl|axl)$/.test(lower)) return UPI_CHANNELS.PHONEPE;
  if (/@(paytm|ptyes|ptaxis|pthdfc|ptsbi)$/.test(lower)) return UPI_CHANNELS.PAYTM;
  if (/@(upi|bhim)$/.test(lower)) return UPI_CHANNELS.BHIM;
  return UPI_CHANNELS.OTHER_UPI;
}
