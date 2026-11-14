import crypto from "crypto";
import { AppError } from "../../../../common/errors/AppError.js";

export class HandleRazorpayWebhookUseCase {
  constructor({ paymentOrderRepository, entitlementService, invoiceService }) {
    this.paymentOrderRepository = paymentOrderRepository;
    this.entitlementService = entitlementService;
    this.invoiceService = invoiceService;
  }

  async execute({ rawBody, signature, payload }) {
    const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
    if (!webhookSecret) {
      throw new AppError(
        "Razorpay webhook verification is not configured.",
        503,
        "RAZORPAY_WEBHOOK_SECRET_MISSING",
      );
    }

    const signatureText = String(signature || "").trim();
    if (!/^[a-f\d]{64}$/i.test(signatureText)) {
      throw new AppError(
        "Razorpay webhook signature is missing or invalid.",
        401,
        "INVALID_WEBHOOK_SIGNATURE",
      );
    }

    const rawBodyBuffer = Buffer.isBuffer(rawBody)
      ? rawBody
      : Buffer.from(String(rawBody ?? ""), "utf8");
    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBodyBuffer)
      .digest();
    const receivedSignature = Buffer.from(signatureText, "hex");
    if (
      receivedSignature.length !== expectedSignature.length ||
      !crypto.timingSafeEqual(expectedSignature, receivedSignature)
    ) {
      throw new AppError(
        "Invalid Razorpay webhook signature.",
        401,
        "INVALID_WEBHOOK_SIGNATURE",
      );
    }

    const event = payload?.event;
    if (!["payment.captured", "order.paid"].includes(event)) {
      return { status: "ignored", event: event || null };
    }

    const paymentEntity = payload?.payload?.payment?.entity;
    const orderEntity = payload?.payload?.order?.entity;
    const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
    if (!razorpayOrderId) {
      throw new AppError(
        "Razorpay paid event is missing its order ID.",
        400,
        "WEBHOOK_ORDER_ID_MISSING",
      );
    }

    const paymentOrder =
      await this.paymentOrderRepository.findByRazorpayOrderId(razorpayOrderId);
    if (!paymentOrder) {
      return { status: "ignored", event, reason: "unknown_order" };
    }

    const paidAmount = paymentEntity?.amount ?? orderEntity?.amount_paid;
    const paidCurrency = paymentEntity?.currency ?? orderEntity?.currency;
    if (
      !Number.isSafeInteger(Number(paidAmount)) ||
      Number(paidAmount) !== Number(paymentOrder.amount) ||
      String(paidCurrency || "").toUpperCase() !==
        String(paymentOrder.currency || "INR").toUpperCase()
    ) {
      throw new AppError(
        "Razorpay paid amount or currency does not match the order.",
        400,
        "WEBHOOK_PAYMENT_MISMATCH",
      );
    }

    if (paymentEntity?.status && paymentEntity.status !== "captured") {
      return { status: "ignored", event, reason: "payment_not_captured" };
    }
    if (orderEntity?.status && orderEntity.status !== "paid") {
      return { status: "ignored", event, reason: "order_not_paid" };
    }

    const razorpayPaymentId = paymentEntity?.id || paymentOrder.razorpayPaymentId;
    if (paymentOrder.status !== "PAID") {
      if (this.entitlementService && paymentOrder.planId) {
        if (this.entitlementService.changeSubscriptionForPayment) {
          await this.entitlementService.changeSubscriptionForPayment(
            paymentOrder.id,
            paymentOrder.organizationId,
            paymentOrder.planId,
            paymentOrder.billingInterval,
          );
        } else {
          await this.entitlementService.changeSubscription(
            paymentOrder.organizationId,
            paymentOrder.planId,
            paymentOrder.billingInterval,
          );
        }
      }

      await this.paymentOrderRepository.updateStatus(paymentOrder.id, "PAID", {
        razorpayPaymentId,
        metadata: payload,
      });
    }

    // Invoice generation is idempotent and may be retried after the webhook.
    if (this.invoiceService) {
      this.invoiceService
        .generateAndDeliverInvoice({
          organizationId: paymentOrder.organizationId,
          paymentOrderId: paymentOrder.id,
          razorpayOrderId: paymentOrder.razorpayOrderId,
          razorpayPaymentId,
          planId: paymentOrder.planId,
          billingInterval: paymentOrder.billingInterval,
        })
        .catch((err) => {
          console.error("[INVOICE WEBHOOK BACKGROUND ERROR]", err.message);
        });
    }

    return { status: "processed", event };
  }
}
