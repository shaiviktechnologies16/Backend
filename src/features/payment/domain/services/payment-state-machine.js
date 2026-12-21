import { AppError } from "../../../../common/errors/AppError.js";
import { PAYMENT_STATUSES as S } from "../constants/payment-statuses.js";

const ALLOWED_TRANSITIONS = Object.freeze({
  [S.CREATED]: new Set([S.INITIATED, S.PROCESSING, S.SUCCESS, S.FAILED, S.CANCELLED, S.EXPIRED]),
  [S.INITIATED]: new Set([S.PROCESSING, S.SUCCESS, S.FAILED, S.CANCELLED, S.EXPIRED]),
  [S.PROCESSING]: new Set([S.SUCCESS, S.FAILED, S.CANCELLED, S.EXPIRED]),
  [S.SUCCESS]: new Set([S.PARTIALLY_REFUNDED, S.REFUNDED]),
  [S.FAILED]: new Set([S.INITIATED, S.PROCESSING, S.SUCCESS]),
  [S.CANCELLED]: new Set([S.INITIATED]),
  [S.EXPIRED]: new Set([]),
  [S.PARTIALLY_REFUNDED]: new Set([S.PARTIALLY_REFUNDED, S.REFUNDED]),
  [S.REFUNDED]: new Set([]),
});

export function canTransitionPaymentStatus(fromStatus, toStatus) {
  if (!fromStatus || !toStatus) return false;
  if (fromStatus === toStatus) return true;
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  return Boolean(allowed && allowed.has(toStatus));
}

export function assertValidPaymentTransition(fromStatus, toStatus) {
  if (!canTransitionPaymentStatus(fromStatus, toStatus)) {
    throw new AppError(
      `Invalid payment status transition from ${fromStatus} to ${toStatus}.`,
      409,
      "INVALID_STATUS_TRANSITION",
    );
  }
}

export function isTerminalPaymentStatus(status) {
  return [S.SUCCESS, S.FAILED, S.CANCELLED, S.EXPIRED, S.REFUNDED].includes(status);
}
