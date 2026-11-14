import { AppError } from "../../../../common/errors/AppError.js";

const PLATFORM_ROLES = new Set(["PLATFORM_ADMIN", "PLATFORM_MANAGER"]);

function resolveOrganizationId(req) {
  const contextOrganizationId =
    req.context?.organization?.id || req.context?.organizationId || null;
  const requestedOrganizationId = req.body?.organizationId || null;
  const platformRole = req.context?.user?.platformRole || req.user?.platformRole;
  const isPlatformOperator = PLATFORM_ROLES.has(platformRole);

  if (
    contextOrganizationId &&
    requestedOrganizationId &&
    contextOrganizationId !== requestedOrganizationId
  ) {
    throw new AppError(
      "Payment order organization does not match the selected workspace.",
      403,
      "PAYMENT_ORGANIZATION_FORBIDDEN",
    );
  }

  if (contextOrganizationId) return contextOrganizationId;
  if (isPlatformOperator) return requestedOrganizationId;

  throw new AppError(
    "Select a workspace before managing its payment.",
    403,
    "PAYMENT_WORKSPACE_REQUIRED",
  );
}

export class PaymentController {
  constructor({
    createPaymentOrderUseCase,
    verifyPaymentUseCase,
    handleRazorpayWebhookUseCase,
  }) {
    this.createPaymentOrderUseCase = createPaymentOrderUseCase;
    this.verifyPaymentUseCase = verifyPaymentUseCase;
    this.handleRazorpayWebhookUseCase = handleRazorpayWebhookUseCase;
  }

  createOrder = async (req, res, next) => {
    try {
      const organizationId = resolveOrganizationId(req);

      const { planId, billingInterval, amount, currency, receipt, notes } =
        req.body || {};

      const result = await this.createPaymentOrderUseCase.execute({
        organizationId,
        planId,
        billingInterval,
        amount,
        currency,
        receipt,
        notes,
      });

      res.status(201).json({
        success: true,
        order_id: result.order_id,
        amount: result.amount,
        currency: result.currency,
        key_id: result.key_id,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  verifyPayment = async (req, res, next) => {
    try {
      const organizationId = resolveOrganizationId(req);

      const {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        order_id,
        payment_id,
        razorpay_signature,
        signature,
      } = req.body || {};

      const result = await this.verifyPaymentUseCase.execute({
        organizationId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        order_id,
        payment_id,
        razorpay_signature,
        signature,
      });

      res.json({
        success: true,
        message: result.message || "Payment verified successfully",
        order_id: result.order_id,
        payment_id: result.payment_id,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  webhook = async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body)) {
        throw new AppError(
          "Razorpay webhook body is missing or invalid.",
          400,
          "INVALID_WEBHOOK_BODY",
        );
      }

      let payload;
      try {
        payload = JSON.parse(req.body.toString("utf8"));
      } catch {
        throw new AppError(
          "Razorpay webhook body is not valid JSON.",
          400,
          "INVALID_WEBHOOK_BODY",
        );
      }

      const result = await this.handleRazorpayWebhookUseCase.execute({
        rawBody: req.body,
        signature: req.headers["x-razorpay-signature"],
        payload,
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}
