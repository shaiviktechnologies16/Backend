import { Router } from "express";

import {
  createPlanValidator,
  updatePlanValidator,
  updateUsageLimitValidator,
  updatePlanModelsValidator,
} from "../validators/plan.validator.js";

export function createPlanRoutes({
  planController,
  middleware = [],
  organizationMiddleware = [],
}) {
  const router = Router();
  if (organizationMiddleware.length === 0) {
    throw new Error("Organization plan routes require authenticated workspace context.");
  }

  const requireOrganizationScope = (req, res, next) => {
    const contextOrganizationId =
      req.context?.organization?.id || req.context?.organizationId;
    if (!contextOrganizationId || contextOrganizationId !== req.params.organizationId) {
      return res.status(404).json({
        success: false,
        error: {
          code: "ORGANIZATION_NOT_FOUND",
          message: "Organization was not found in the selected workspace.",
        },
      });
    }
    return next();
  };

  const requireBillingManager = (req, res, next) => {
    const platformRole = req.context?.user?.platformRole || req.user?.platformRole;
    const memberRole = req.context?.membership?.role;
    if (
      ["PLATFORM_ADMIN", "PLATFORM_MANAGER"].includes(platformRole) ||
      ["OWNER", "ADMIN"].includes(memberRole)
    ) {
      return next();
    }
    return res.status(403).json({
      success: false,
      error: {
        code: "BILLING_MANAGEMENT_FORBIDDEN",
        message: "Workspace owner or admin permission is required.",
      },
    });
  };
  const organizationAccess = [
    ...organizationMiddleware,
    requireOrganizationScope,
  ];

  router.get("/public", planController.getPlans);

  // Organization-specific routes MUST come before parameterized /:id routes
  router.get(
    "/organizations/:organizationId/subscription",
    ...organizationAccess,
    planController.getSubscription,
  );

  router.post(
    "/organizations/:organizationId/subscription/change",
    ...organizationAccess,
    requireBillingManager,
    planController.changeSubscription,
  );

  router.post(
    "/organizations/:organizationId/subscription/dev/reset",
    ...organizationAccess,
    requireBillingManager,
    planController.resetSubscriptionDev,
  );

  router.get(
    "/organizations/:organizationId/invoices",
    ...organizationAccess,
    planController.getInvoices,
  );

  router.get(
    "/organizations/:organizationId/invoices/:invoiceId/download",
    ...organizationAccess,
    planController.downloadInvoice,
  );

  router.post(
    "/organizations/:organizationId/invoices/:invoiceId/resend-whatsapp",
    ...organizationAccess,
    requireBillingManager,
    planController.resendInvoiceWhatsapp,
  );

  router.patch(
    "/organizations/:organizationId/plan",
    ...middleware,
    planController.assignPlanToOrganization,
  );

  // Root and generic ID routes
  router.get("/", ...middleware, planController.getPlans);

  router.post(
    "/",
    ...middleware,
    createPlanValidator,
    planController.createPlan,
  );

  router.patch(
    "/:id/usage-limit",
    ...middleware,
    updateUsageLimitValidator,
    planController.updateUsageLimit,
  );

  router.put(
    "/:id/models",
    ...middleware,
    updatePlanModelsValidator,
    planController.updatePlanModels,
  );

  router.get("/:id", ...middleware, planController.getPlan);

  router.patch(
    "/:id",
    ...middleware,
    updatePlanValidator,
    planController.updatePlan,
  );

  router.delete("/:id", ...middleware, planController.deletePlan);

  return router;
}
