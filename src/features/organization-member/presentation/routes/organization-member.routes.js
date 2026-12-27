import { Router } from "express";
import { createOrganizationRequestScopeMiddleware } from "../../../../common/middleware/organization-request-scope.middleware.js";

import {
  addMemberValidator,
  updateMemberRoleValidator,
} from "../validators/organization-member.validator.js";

const createOrganizationMemberRoutes = (
  organizationMemberController,
  authMiddleware,
  entitlementMiddleware,
  organizationContextMiddleware,
  viewPermissionMiddleware,
  updatePermissionMiddleware,
  whatsappViewPermissionMiddleware,
) => {
  const router = Router();
  const organizationScope = createOrganizationRequestScopeMiddleware(
    organizationContextMiddleware,
  );
  const viewOrganization = [
    authMiddleware,
    ...organizationScope,
    viewPermissionMiddleware,
  ];
  const updateOrganization = [
    authMiddleware,
    ...organizationScope,
    updatePermissionMiddleware,
  ];
  const viewWhatsappSettings = [
    authMiddleware,
    ...organizationScope,
    whatsappViewPermissionMiddleware,
  ];

  const checkMemberLimit = (req, res, next) => {
    if (!entitlementMiddleware) return next();
    if (
      req.user?.platformRole === "PLATFORM_ADMIN" ||
      req.user?.platformRole === "PLATFORM_MANAGER"
    ) {
      return next();
    }
    entitlementMiddleware.enforceResourceLimit("TEAM_MEMBERS")(req, res, next);
  };

  router.get("/", ...viewOrganization, organizationMemberController.getMembers);

  router.post(
    "/",
    ...updateOrganization,
    checkMemberLimit,
    addMemberValidator,
    organizationMemberController.addMember,
  );

  router.patch(
    "/:userId/role",
    ...updateOrganization,
    updateMemberRoleValidator,
    organizationMemberController.updateMemberRole,
  );

  router.get(
    "/:userId/permissions",
    ...viewOrganization,
    organizationMemberController.getMemberPermissions,
  );

  router.patch(
    "/:userId/permissions",
    ...updateOrganization,
    organizationMemberController.updateMemberPermissions,
  );

  router.delete(
    "/:userId",
    ...updateOrganization,
    organizationMemberController.removeMember,
  );

  router.get(
    "/enquiry-notification-recipients",
    ...viewWhatsappSettings,
    organizationMemberController.getEnquiryNotificationRecipients,
  );

  router.patch(
    "/enquiry-notification-recipients",
    ...updateOrganization,
    organizationMemberController.updateEnquiryNotificationRecipients,
  );
  return router;
};

export default createOrganizationMemberRoutes;
