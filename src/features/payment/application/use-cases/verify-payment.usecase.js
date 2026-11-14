import crypto from "crypto";
import { AppError } from "../../../../common/errors/AppError.js";

export class VerifyPaymentUseCase {
  constructor({
    paymentOrderRepository,
    entitlementService,
    getPlatformConfigUseCase,
    invoiceService,
  }) {
    this.paymentOrderRepository = paymentOrderRepository;
    this.entitlementService = entitlementService;
    this.getPlatformConfigUseCase = getPlatformConfigUseCase;
    this.invoiceService = invoiceService;
  }

  async execute({
    organizationId,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    order_id,
    payment_id,
    razorpay_signature,
    signature,
  }) {
    const finalOrderId = razorpayOrderId || order_id;
    const finalPaymentId = razorpayPaymentId || payment_id;
    const finalSignature = razorpaySignature || razorpay_signature || signature;

    if (!finalOrderId || !finalPaymentId || !finalSignature) {
      throw new AppError(
        "Missing required payment verification fields (order_id, payment_id, razorpay_signature).",
        400,
        "MISSING_FIELDS",
      );
    }

    let paymentOrder = null;
    if (this.paymentOrderRepository) {
      paymentOrder = await this.paymentOrderRepository.findByRazorpayOrderId(finalOrderId);
    }

    if (
      paymentOrder?.organizationId &&
      organizationId &&
      paymentOrder.organizationId !== organizationId
    ) {
      throw new AppError(
        "Payment order was not found for the selected workspace.",
        404,
        "PAYMENT_ORDER_NOT_FOUND",
      );
    }

    // A scoped, already-settled order is safe to acknowledge idempotently; no
    // payment or entitlement state is changed on this path.
    if (paymentOrder && paymentOrder.status === "PAID") {
      return {
        success: true,
        message: "Payment already verified and processed.",
        order_id: finalOrderId,
        payment_id: finalPaymentId,
        orderId: paymentOrder.id,
      };
    }

    let dbKeySecret = this.getPlatformConfigUseCase
      ? await this.getPlatformConfigUseCase.getValue("RAZORPAY_KEY_SECRET")
      : null;
    let dbKeyId = this.getPlatformConfigUseCase
      ? await this.getPlatformConfigUseCase.getValue("RAZORPAY_KEY_ID")
      : null;

    if (dbKeySecret && (dbKeySecret === "YOUR_RAZORPAY_TEST_SECRET" || dbKeySecret.trim() === "")) {
      dbKeySecret = null;
    }

    const keySecret =
      dbKeySecret ||
      process.env.RAZORPAY_KEY_SECRET ||
      (process.env.NODE_ENV === "test" ? "test_razorpay_secret" : null);
    const keyId = dbKeyId || process.env.RAZORPAY_KEY_ID;

    if (!keySecret) {
      throw new AppError(
        "Razorpay key secret is not configured for signature verification.",
        500,
        "RAZORPAY_SECRET_MISSING",
      );
    }

    // Verify Razorpay HMAC-SHA256 signature
    const expectedSignature = crypto
      .createHmac("sha256", keySecret)
      .update(`${finalOrderId}|${finalPaymentId}`)
      .digest();
    const receivedSignature = /^[a-f\d]{64}$/i.test(finalSignature)
      ? Buffer.from(finalSignature, "hex")
      : Buffer.alloc(0);

    if (
      receivedSignature.length !== expectedSignature.length ||
      !crypto.timingSafeEqual(expectedSignature, receivedSignature)
    ) {
      throw new AppError(
        "Payment signature verification failed.",
        400,
        "INVALID_SIGNATURE",
      );
    }

    if (process.env.NODE_ENV !== "test") {
      if (!keyId) {
        throw new AppError(
          "Razorpay key ID is not configured for payment status verification.",
          503,
          "RAZORPAY_KEY_ID_MISSING",
        );
      }

      let providerResponse;
      try {
        providerResponse = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(finalPaymentId)}`,
          {
            headers: {
              Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(8000),
          },
        );
      } catch {
        throw new AppError(
          "Could not confirm payment status with Razorpay. Please retry shortly.",
          503,
          "RAZORPAY_STATUS_UNAVAILABLE",
        );
      }

      if (!providerResponse.ok) {
        throw new AppError(
          "Could not confirm payment status with Razorpay. Please retry shortly.",
          503,
          "RAZORPAY_STATUS_UNAVAILABLE",
        );
      }

      let providerPayment;
      try {
        providerPayment = await providerResponse.json();
      } catch {
        throw new AppError(
          "Could not read payment status from Razorpay. Please retry shortly.",
          503,
          "RAZORPAY_STATUS_UNAVAILABLE",
        );
      }
      if (
        providerPayment.order_id !== finalOrderId ||
        providerPayment.status !== "captured" ||
        (paymentOrder &&
          (Number(providerPayment.amount) !== Number(paymentOrder.amount) ||
            String(providerPayment.currency || "").toUpperCase() !==
              String(paymentOrder.currency || "INR").toUpperCase()))
      ) {
        throw new AppError(
          "Razorpay has not confirmed a captured payment matching this order.",
          409,
          "PAYMENT_NOT_CAPTURED_OR_MISMATCHED",
        );
      }
    }

    let updatedEntitlements = null;

    // Update payment order status to PAID if record exists
    if (paymentOrder) {
      // Upgrade organization plan & subscription if applicable
      if (this.entitlementService && paymentOrder.planId) {
        if (this.entitlementService.changeSubscriptionForPayment) {
          updatedEntitlements =
            await this.entitlementService.changeSubscriptionForPayment(
              paymentOrder.id,
              paymentOrder.organizationId,
              paymentOrder.planId,
              paymentOrder.billingInterval,
            );
        } else {
          updatedEntitlements = await this.entitlementService.changeSubscription(
            paymentOrder.organizationId || organizationId,
            paymentOrder.planId,
            paymentOrder.billingInterval,
          );
        }
      }

      await this.paymentOrderRepository.updateStatus(paymentOrder.id, "PAID", {
        razorpayPaymentId: finalPaymentId,
        razorpaySignature: finalSignature,
      });

      // Trigger Invoice Generation & WhatsApp Delivery asynchronously
      if (this.invoiceService) {
        this.invoiceService
          .generateAndDeliverInvoice({
            organizationId: paymentOrder.organizationId || organizationId,
            paymentOrderId: paymentOrder.id,
            razorpayOrderId: finalOrderId,
            razorpayPaymentId: finalPaymentId,
            planId: paymentOrder.planId,
            billingInterval: paymentOrder.billingInterval,
          })
          .catch((err) => {
            console.error("[INVOICE GENERATION BACKGROUND ERROR]", err.message);
          });
      }
    }

    return {
      success: true,
      message: "Payment verified successfully",
      order_id: finalOrderId,
      payment_id: finalPaymentId,
      orderId: paymentOrder?.id || finalOrderId,
      entitlements: updatedEntitlements,
    };
  }
}
