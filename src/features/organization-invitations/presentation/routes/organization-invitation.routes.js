import { Router } from "express";

import { validate } from "../../../../common/middleware/validate.middleware.js";
import { createOrganizationRequestScopeMiddleware } from "../../../../common/middleware/organization-request-scope.middleware.js";

import {
  createOrganizationInvitationSchema,
  acceptOrganizationInvitationSchema,
} from "../validators/organization-invitation.validator.js";

const createOrganizationInvitationRoutes = (
  organizationInvitationController,
  authMiddleware,
  entitlementMiddleware,
  organizationContextMiddleware,
  updatePermissionMiddleware,
) => {
  const router = Router();
  const createInvitationScope = [
    authMiddleware,
    ...createOrganizationRequestScopeMiddleware(organizationContextMiddleware),
    updatePermissionMiddleware,
  ];

  const checkMemberLimit = (req, res, next) => {
    if (!entitlementMiddleware) return next();
    entitlementMiddleware.enforceResourceLimit("TEAM_MEMBERS")(req, res, next);
  };

  const optionalAuthMiddleware = (req, res, next) => {
    if (!req.headers.authorization) return next();
    return authMiddleware(req, res, next);
  };

  router.post(
    "/",
    ...createInvitationScope,
    checkMemberLimit,
    validate(createOrganizationInvitationSchema),
    organizationInvitationController.createInvitation,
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
