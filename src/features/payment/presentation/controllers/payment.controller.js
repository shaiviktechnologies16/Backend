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

  if (contextOrganizationId) {
    if (!isPlatformOperator) {
      const memberRole = String(req.context?.membership?.role || "").toUpperCase();
      if (memberRole && memberRole !== "OWNER" && memberRole !== "ADMIN") {
        throw new AppError(
          "Only organization owners or administrators can manage billing and payments.",
          403,
          "BILLING_ADMIN_REQUIRED",
        );
      }
    }
    return contextOrganizationId;
  }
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
    shaivikPaymentsService = null,
    shaivikPaymentsRepository = null,
    planRepository = null,
    entitlementService = null,
    invoiceService = null,
  }) {
    this.createPaymentOrderUseCase = createPaymentOrderUseCase;
    this.verifyPaymentUseCase = verifyPaymentUseCase;
    this.handleRazorpayWebhookUseCase = handleRazorpayWebhookUseCase;
    this.shaivikPaymentsService = shaivikPaymentsService;
    this.shaivikPaymentsRepository = shaivikPaymentsRepository;
    this.planRepository = planRepository;
    this.entitlementService = entitlementService;
    this.invoiceService = invoiceService;
  }

  /**
   * Provider-independent Workspace subscription checkout via Shaivik Pay.
   * Returns only { paymentId, status, amount, currency, checkoutUrl }.
   */
  createSubscriptionCheckout = async (req, res, next) => {
    try {
      const organizationId = resolveOrganizationId(req);
      const { planId, billingInterval = "MONTHLY", successUrl, failureUrl } = req.body || {};

      if (!planId) {
        throw new AppError("Plan ID is required.", 400, "INVALID_PLAN_ID");
      }
      if (!this.planRepository || !this.shaivikPaymentsService || !this.shaivikPaymentsRepository) {
        throw new AppError("Subscription checkout service is unavailable.", 503, "SERVICE_UNAVAILABLE");
      }

      const plan = await this.planRepository.findById(planId);
      if (!plan) {
        throw new AppError("Plan not found.", 404, "PLAN_NOT_FOUND");
      }

      if (this.entitlementService) {
        const currentSubDetails =
          await this.entitlementService.getSubscriptionWithPlan(organizationId);
        const currentPlanCode = String(currentSubDetails?.plan?.code || "").toUpperCase();
        const currentPlanName = String(currentSubDetails?.plan?.name || "").toUpperCase();
        const isCurrentFree =
          currentPlanCode === "FREE" ||
          currentPlanCode === "F-00" ||
          currentPlanName === "FREE" ||
          Number(currentSubDetails?.plan?.priceMonthly ?? 0) <= 0;
        const isCurrentPaidActive =
          currentSubDetails?.subscription?.status === "ACTIVE" && !isCurrentFree;
        if (isCurrentPaidActive) {
          const PLAN_RANK = { FREE: 0, STARTER: 1, BUSINESS: 2, PREMIUM: 3 };
          const currentRank =
            PLAN_RANK[currentSubDetails?.plan?.code?.toUpperCase()] ??
            currentSubDetails?.plan?.displayOrder ??
            0;
          const targetRank =
            PLAN_RANK[plan.code?.toUpperCase()] ?? plan.displayOrder ?? 0;
          if (targetRank < currentRank) {
            throw new AppError(
              "Plan downgrade is not permitted while an active higher-tier subscription is in effect.",
              400,
              "DOWNGRADE_RESTRICTED",
            );
          }

          const BILLING_INTERVAL_RANK = { MONTHLY: 1, QUARTERLY: 2, YEARLY: 3 };
          const currentDurationRank =
            BILLING_INTERVAL_RANK[
              String(currentSubDetails?.subscription?.billingInterval || "MONTHLY").toUpperCase()
            ] ?? 0;
          const targetDurationRank =
            BILLING_INTERVAL_RANK[String(billingInterval || "MONTHLY").toUpperCase()] ?? 0;
          if (targetRank === currentRank && targetDurationRank < currentDurationRank) {
            throw new AppError(
              "Switching to a shorter billing duration is not permitted while an active longer-duration subscription is in effect.",
              400,
              "DOWNGRADE_RESTRICTED",
            );
          }
        }
      }

      let price = Number(plan.priceMonthly ?? 0);
      if (billingInterval === "YEARLY") {
        price =
          Number(plan.priceYearly ?? 0) ||
          Math.round(Number(plan.priceMonthly ?? 0) * 12 * 0.8);
      } else if (billingInterval === "QUARTERLY") {
        price = Math.round(Number(plan.priceMonthly ?? 0) * 3 * 0.9);
      }
      if (!Number.isFinite(price) || price < 1) {
        throw new AppError("Order amount must be at least ₹1.", 400, "INVALID_AMOUNT");
      }

      const apps = await this.shaivikPaymentsRepository.listApplications();
      const activeApp =
        apps.find((a) => a.isActive && a.name === "Shaivik AI Platform") ||
        apps.find((a) => a.isActive);
      if (!activeApp) {
        throw new AppError(
          "No active Shaivik Payments application is configured for platform subscriptions.",
          503,
          "PAYMENT_APP_NOT_CONFIGURED",
        );
      }

      const user = req.context?.user || req.user || {};
      const referenceId = `sub_${organizationId.slice(0, 8)}_${Date.now()}`;
      // Only forward caller return URLs when their origin is allowed by the app
      const allowedOrigins = Array.isArray(activeApp.allowedOrigins)
        ? activeApp.allowedOrigins.map((o) => {
            try { return new URL(o).origin.toLowerCase(); } catch { return ""; }
          }).filter(Boolean)
        : [];
      const isAllowedReturn = (raw) => {
        if (!raw) return false;
        try {
          const parsed = new URL(raw);
          if (activeApp.environment === "LIVE" && parsed.protocol !== "https:") return false;
          return allowedOrigins.includes(parsed.origin.toLowerCase());
        } catch {
          return false;
        }
      };
      const safeSuccessUrl = isAllowedReturn(successUrl) ? successUrl : undefined;
      const safeFailureUrl = isAllowedReturn(failureUrl) ? failureUrl : undefined;

      let orgCustomer = {};
      if (typeof this.invoiceService?.resolveOrganizationCustomer === "function") {
        try {
          orgCustomer = (await this.invoiceService.resolveOrganizationCustomer(organizationId)) || {};
        } catch {
          orgCustomer = {};
        }
      }

      const result = await this.shaivikPaymentsService.createPayment({
        application: activeApp,
        input: {
          amount: price,
          currency: (plan.currency || "INR").toUpperCase(),
          paymentMethod: "UPI",
          referenceId,
          description: `${plan.name} (${billingInterval})`,
          customer: {
            name: user.name || orgCustomer.name || undefined,
            email: user.email || orgCustomer.email || undefined,
            phone: user.phone || orgCustomer.phone || undefined,
          },
          successUrl: safeSuccessUrl,
          failureUrl: safeFailureUrl,
          metadata: {
            source: "workspace_subscription",
            organizationId,
            planId: plan.id,
            planName: plan.name,
            billingInterval,
          },
        },
      });

      return res.status(result.duplicate ? 200 : 201).json({
        success: true,
        data: {
          paymentId: result.paymentId,
          status: result.status,
          amount: result.amount,
          currency: result.currency,
          checkoutUrl: result.checkoutUrl,
        },
      });
    } catch (error) {
      return next(error);
    }
  };

  /**
   * Verifies backend-authoritative Shaivik payment status and activates subscription
   * ONLY when payment.status === 'SUCCESS'.
   */
  confirmSubscriptionCheckout = async (req, res, next) => {
    try {
      const organizationId = resolveOrganizationId(req);
      const paymentId = String(req.body?.paymentId || "").trim();
      if (!paymentId) {
        throw new AppError("paymentId is required.", 400, "MISSING_PAYMENT_ID");
      }
      if (!this.shaivikPaymentsRepository || !this.entitlementService) {
        throw new AppError("Subscription activation service unavailable.", 503, "SERVICE_UNAVAILABLE");
      }

      const payment = await this.shaivikPaymentsRepository.findPaymentByPublicId(paymentId);
      if (
        !payment ||
        payment.metadata?.source !== "workspace_subscription" ||
        payment.metadata?.organizationId !== organizationId
      ) {
        throw new AppError("Subscription payment not found for this workspace.", 404, "PAYMENT_NOT_FOUND");
      }

      // A subscription may only be activated from a fully successful payment.
      // Partially/refunded payments must never grant a new entitlement.
      if (payment.status !== "SUCCESS") {
        return res.json({
          success: true,
          data: {
            paymentId: payment.paymentId,
            status: payment.status,
            activated: false,
            failureReason: payment.failureReason || null,
          },
        });
      }

      if (payment.metadata?.subscriptionActivated) {
        return res.json({
          success: true,
          data: {
            paymentId: payment.paymentId,
            status: payment.status,
            activated: true,
            alreadyActivated: true,
          },
        });
      }

      const { planId, billingInterval = "MONTHLY" } = payment.metadata;
      let updatedEntitlements = null;
      if (this.entitlementService.changeSubscriptionForShaivikPayment) {
        updatedEntitlements = await this.entitlementService.changeSubscriptionForShaivikPayment(
          payment.id,
          organizationId,
          planId,
          billingInterval,
        );
      } else {
        updatedEntitlements = await this.entitlementService.changeSubscription(
          organizationId,
          planId,
          billingInterval,
        );
      }

      await this.shaivikPaymentsRepository.updatePaymentByPublicId(payment.paymentId, {
        metadata: {
          ...payment.metadata,
          subscriptionActivated: true,
          subscriptionActivatedAt: new Date().toISOString(),
        },
      });

      if (this.invoiceService?.generateAndDeliverInvoice) {
        this.invoiceService
          .generateAndDeliverInvoice({
            organizationId,
            paymentOrderId: null,
            razorpayOrderId: payment.providerOrderId || null,
            razorpayPaymentId: payment.providerPaymentId || payment.paymentId,
            planId,
            billingInterval,
            skipLegacyPaymentOrderLookup: true,
            amountOverride: Number(payment.amount),
            currencyOverride: payment.currency || "INR",
            paymentDateOverride: payment.paidAt || payment.updatedAt || new Date(),
          })
          .catch((err) => {
            console.error(
              "[SHAIVIK PAY INVOICE GENERATION ERROR]",
              err?.message || err,
            );
          });
      }

      return res.json({
        success: true,
        data: {
          paymentId: payment.paymentId,
          status: payment.status,
          activated: true,
          entitlements: updatedEntitlements,
        },
      });
    } catch (error) {
      return next(error);
    }
  };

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
