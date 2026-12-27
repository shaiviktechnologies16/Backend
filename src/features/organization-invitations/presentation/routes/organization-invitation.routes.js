import { Router } from "express";

import { validate } from "../../../../common/middleware/validate.middleware.js";
import { createOrganizationRequestScopeMiddleware } from "../../../../common/middleware/organization-request-scope.middleware.js";
import {
  ACCESS_TOKEN_COOKIE,
  getCookie,
} from "../../../../common/security/auth-cookie.js";

import {
  createOrganizationInvitationSchema,
  acceptOrganizationInvitationSchema,
} from "../validators/organization-invitation.validator.js";

const createOrganizationInvitationRoutes = (
  organizationInvitationController,
  authMiddleware,
  entitlementMiddleware,
  organizationContextMiddleware,
  viewPermissionMiddleware,
  updatePermissionMiddleware,
) => {
  const router = Router();
  const viewInvitationScope = [
    authMiddleware,
    ...createOrganizationRequestScopeMiddleware(organizationContextMiddleware),
    ...(viewPermissionMiddleware ? [viewPermissionMiddleware] : []),
  ];
  const createInvitationScope = [
    authMiddleware,
    ...createOrganizationRequestScopeMiddleware(organizationContextMiddleware),
    updatePermissionMiddleware,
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

  const optionalAuthMiddleware = (req, res, next) => {
    const hasBearer = Boolean(req.headers.authorization);
    const hasAccessCookie = Boolean(getCookie(req, ACCESS_TOKEN_COOKIE));
    if (!hasBearer && !hasAccessCookie) return next();

    return authMiddleware(req, res, (err) => {
      if (err) {
        req.user = undefined;
      }
      return next();
    });
  };

  router.get(
    "/",
    ...viewInvitationScope,
    organizationInvitationController.listInvitations,
  );

  router.post(
    "/",
    ...createInvitationScope,
    checkMemberLimit,
    validate(createOrganizationInvitationSchema),
    organizationInvitationController.createInvitation,
  );

  router.post(
    "/:invitationId/resend",
    ...createInvitationScope,
    organizationInvitationController.resendInvitation,
  );

  router.delete(
    "/:invitationId",
    ...createInvitationScope,
    organizationInvitationController.deleteInvitation,
  );

  router.get("/:token", organizationInvitationController.validateInvitation);

  router.post(
    "/:token/accept",
    optionalAuthMiddleware,
    validate(acceptOrganizationInvitationSchema),
    organizationInvitationController.acceptInvitation,
  );

  return router;
};

export default createOrganizationInvitationRoutes;
