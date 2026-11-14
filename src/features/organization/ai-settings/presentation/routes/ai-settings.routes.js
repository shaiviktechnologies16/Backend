import express from "express";

export function createAISettingsRoutes({
  aiSettingsController,
  authMiddleware,
  organizationContextMiddleware,
  viewPermissionMiddleware,
  updatePermissionMiddleware,
}) {
  const router = express.Router();

  const ensureOrganizationPathMatchesContext = (req, res, next) => {
    const contextOrganizationId = req.context?.organization?.id;
    if (
      !contextOrganizationId ||
      String(contextOrganizationId) !== String(req.params.organizationId)
    ) {
      return res.status(403).json({
        success: false,
        code: "ORGANIZATION_ACCESS_DENIED",
        message: "You are not allowed to access these organization settings.",
      });
    }

    return next();
  };

  router.use(
    "/:organizationId/ai-settings",
    authMiddleware,
    organizationContextMiddleware,
    ensureOrganizationPathMatchesContext,
  );

  router.get(
    "/:organizationId/ai-settings",
    viewPermissionMiddleware,
    aiSettingsController.get,
  );

  router.patch(
    "/:organizationId/ai-settings",
    updatePermissionMiddleware,
    aiSettingsController.update,
  );

  return router;
}
