import { Router } from "express";
import { createPublicRateLimit } from "../../../../common/middleware/public-rate-limit.middleware.js";
import { PAYMENT_PERMISSIONS } from "../../domain/constants/payment-permissions.js";

const publicPaymentLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-payments",
  maxAttempts: 60,
  windowSeconds: 60,
});

const createPaymentLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-pay-create",
  maxAttempts: 30,
  windowSeconds: 60,
});

const refundLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-pay-refund",
  maxAttempts: 10,
  windowSeconds: 60,
});

const rotateLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-pay-rotate",
  maxAttempts: 5,
  windowSeconds: 60,
});

const configLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-pay-config",
  maxAttempts: 15,
  windowSeconds: 60,
});

const reconcileLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-pay-reconcile",
  maxAttempts: 15,
  windowSeconds: 60,
});

const webhookReplayLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-pay-wh-replay",
  maxAttempts: 15,
  windowSeconds: 60,
});

const providerTestLimiter = createPublicRateLimit({
  keyPrefix: "shaivik-pay-prov-test",
  maxAttempts: 10,
  windowSeconds: 60,
});

export function requireRecentAuth({ windowMinutes = Number(process.env.PAYMENT_RECENT_AUTH_WINDOW_MINUTES || 15), enforce = process.env.NODE_ENV === "production" || process.env.PAYMENT_ENFORCE_RECENT_AUTH === "true" } = {}) {
  return (req, res, next) => {
    if (!enforce) return next();
    const user = req.user;
    if (!user) {
      return res.status(401).json({
        success: false,
        errorCode: "AUTHENTICATION_REQUIRED",
        message: "Authentication required.",
      });
    }
    const rawAuthTs = user.authTime ?? user.auth_time ?? user.iat ?? null;
    if (!rawAuthTs) {
      return res.status(401).json({
        success: false,
        errorCode: "RECENT_AUTH_REQUIRED",
        message: "Please re-authenticate to perform this high-risk payment action.",
      });
    }
    const authMs = Number(rawAuthTs) > 1e12 ? Number(rawAuthTs) : Number(rawAuthTs) * 1000;
    const ageMs = Date.now() - authMs;
    if (!Number.isFinite(ageMs) || ageMs > windowMinutes * 60 * 1000) {
      return res.status(401).json({
        success: false,
        errorCode: "RECENT_AUTH_REQUIRED",
        message: `Please re-authenticate (recent auth window is ${windowMinutes} minutes).`,
      });
    }
    return next();
  };
}

/**
 * Granular RBAC guard for Shaivik Payments operations.
 * Platform Admins hold all payment permissions; any other role must carry the
 * explicit permission string on req.user.permissions.
 */
export function requirePaymentPermission(permission) {
  return (req, res, next) => {
    const user = req.user;
    if (!user) {
      return res.status(401).json({
        success: false,
        errorCode: "AUTHENTICATION_REQUIRED",
        message: "Authentication required.",
      });
    }
    const role = String(user.platformRole || user.role || "").toUpperCase();
    if (role === "PLATFORM_ADMIN" || role === "SUPER_ADMIN") {
      return next();
    }
    const perms = Array.isArray(user.permissions) ? user.permissions : [];
    if (perms.includes(permission)) {
      return next();
    }
    return res.status(403).json({
      success: false,
      errorCode: "INSUFFICIENT_PAYMENT_PERMISSION",
      message: `Missing required permission: ${permission}.`,
    });
  };
}

export function requireTwoFactorCode(twoFactorService) {
  return async (req, res, next) => {
    if (!twoFactorService) {
      return res.status(503).json({ success: false, errorCode: "TWO_FACTOR_UNAVAILABLE", message: "Two-factor authentication service is unavailable." });
    }
    if (!(await twoFactorService.isPaymentTwoFactorRequired())) return next();
    const code = String(req.body?.twoFactorCode || "").trim();
    if (!code) {
      return res.status(401).json({ success: false, errorCode: "TWO_FACTOR_REQUIRED", message: "Enter your authenticator or recovery code to issue a refund." });
    }
    try {
      await twoFactorService.verifyCodeOrRecovery(req.user?.id, code);
      if (req.body && typeof req.body === "object") delete req.body.twoFactorCode;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function createShaivikPaymentsRoutes({
  controller,
  apiAuthMiddleware,
}) {
  const router = Router();

  // Never let workspace payment routes (e.g. /subscription-checkout/confirm)
  // get swallowed by /:paymentId/* handlers mounted before legacy routes.
  const RESERVED_PAYMENT_SLUGS = new Set([
    "subscription-checkout",
    "webhook",
    "create-order",
    "verify",
    "verify-payment",
  ]);
  router.param("paymentId", (_req, _res, next, value) => {
    if (RESERVED_PAYMENT_SLUGS.has(String(value || "").toLowerCase())) {
      return next("router");
    }
    return next();
  });

  // Client API (authenticated with Shaivik application API key & secret)
  router.post("/", createPaymentLimiter, apiAuthMiddleware, controller.createPayment);
  router.post("/:paymentId/refunds", refundLimiter, apiAuthMiddleware, controller.createRefund);

  // Hosted Checkout & Public Status Verification (safe non-secret data only)
  router.get("/:paymentId/checkout", publicPaymentLimiter, controller.getCheckout);
  router.get("/:paymentId/receipt.pdf", publicPaymentLimiter, controller.downloadPublicReceiptPdf);
  router.post("/:paymentId/upi-intent", publicPaymentLimiter, controller.createUpiIntent);
  router.post("/:paymentId/upi-qr", publicPaymentLimiter, controller.createUpiQr);
  router.post("/:paymentId/simulate-test", publicPaymentLimiter, controller.simulateTestPayment);
  router.get("/:paymentId/status", publicPaymentLimiter, controller.getPaymentStatus);
  router.post("/:paymentId/confirm", publicPaymentLimiter, controller.confirmPayment);
  router.get("/:paymentId", publicPaymentLimiter, controller.getPayment);

  return router;
}

export function createPaymentWebhookRoutes({ controller }) {
  const router = Router();
  router.post("/razorpay", controller.razorpayWebhook);
  router.post("/phonepe", controller.phonepeWebhook);
  router.post("/cashfree", controller.cashfreeWebhook);
  router.post("/paytm", controller.paytmWebhook);
  return router;
}

export function createPlatformPaymentsRoutes({ controller, middleware = [], twoFactorService = null }) {
  const router = Router();
  if (middleware.length > 0) {
    router.use(...middleware);
  }

  const recentAuth = requireRecentAuth();

  router.get("/health", requirePaymentPermission(PAYMENT_PERMISSIONS.VIEW), controller.getOperationalHealth);
  router.get("/dashboard", requirePaymentPermission(PAYMENT_PERMISSIONS.VIEW), controller.getDashboard);
  router.get("/security", requirePaymentPermission(PAYMENT_PERMISSIONS.AUDIT_VIEW), controller.getSecurityOverview);
  router.patch("/security/alerts/:id", recentAuth, requirePaymentPermission(PAYMENT_PERMISSIONS.AUDIT_VIEW), controller.updateAlertStatus);
  router.post("/transactions/reconcile-stuck", recentAuth, reconcileLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.RECONCILE), controller.reconcileStuckPayments);
  router.get("/transactions", requirePaymentPermission(PAYMENT_PERMISSIONS.TRANSACTION_VIEW), controller.listTransactions);
  router.get("/transactions/:paymentId/pdf", requirePaymentPermission(PAYMENT_PERMISSIONS.TRANSACTION_VIEW), controller.downloadAdminTransactionPdf);
  router.get("/transactions/:paymentId", requirePaymentPermission(PAYMENT_PERMISSIONS.TRANSACTION_VIEW), controller.getTransactionDetail);
  router.post("/transactions/:paymentId/reconcile", recentAuth, reconcileLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.RECONCILE), controller.reconcilePayment);
  router.post("/transactions/:paymentId/refunds", recentAuth, refundLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.REFUND_CREATE), requireTwoFactorCode(twoFactorService), controller.createRefund);

  router.get("/merchants", requirePaymentPermission(PAYMENT_PERMISSIONS.VIEW), controller.listMerchants);
  router.post("/merchants", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.createMerchant);
  router.patch("/merchants/:id", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.updateMerchant);

  router.get("/applications", requirePaymentPermission(PAYMENT_PERMISSIONS.VIEW), controller.listApplications);
  router.get("/applications/:id/readiness", requirePaymentPermission(PAYMENT_PERMISSIONS.AUDIT_VIEW), controller.getProductionReadiness);
  router.post("/applications", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.createApplication);
  router.patch("/applications/:id", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.updateApplication);
  router.post("/applications/:id/rotate-credentials", recentAuth, rotateLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.CREDENTIAL_ROTATE), controller.rotateApplicationCredentials);

  router.get("/providers", requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_VIEW), controller.listProviders);
  router.post("/providers/:provider/toggle-all", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.toggleProviderGlobally);
  router.delete("/providers/:configId", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.deleteProviderConfig);
  router.put("/applications/:id/providers/:provider", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.configureProvider);
  router.post("/applications/:id/providers/:provider/test", recentAuth, providerTestLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.testProviderConfig);
  router.post("/applications/:id/providers/:provider/certify", recentAuth, configLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.PROVIDER_CONFIGURE), controller.certifyProvider);

  router.get("/refunds", requirePaymentPermission(PAYMENT_PERMISSIONS.REFUND_VIEW), controller.listRefunds);
  router.get("/webhooks", requirePaymentPermission(PAYMENT_PERMISSIONS.WEBHOOK_VIEW), controller.listWebhooks);
  router.post("/webhooks/:id/retry", recentAuth, webhookReplayLimiter, requirePaymentPermission(PAYMENT_PERMISSIONS.WEBHOOK_RETRY), controller.retryWebhook);

  return router;
}
