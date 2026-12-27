import { Router } from "express";

import {
  createOrganizationValidator,
  updateOrganizationValidator,
} from "../validators/organization.validator.js";

import { organizationKeyMiddleware } from "../../../../common/middleware/organization-api-key.middleware.js";

import { uploadSingleFile } from "../../../upload/presentation/middleware/upload.middleware.js";

const createOrganizationRoutes = (
  organizationController,
  {
    platformManageMiddleware,
    platformAdminMiddleware,
    logoManageMiddleware = platformManageMiddleware,
  },
) => {
  const router = Router();

  router.get(
    "/",
    ...platformManageMiddleware,
    organizationController.getOrganizations,
  );

  router.get(
    "/public/:organizationId",
    organizationKeyMiddleware,
    organizationController.getPublicOrganization,
  );

  router.get(
    "/:id",
    ...platformManageMiddleware,
    organizationController.getOrganizationById,
  );

  router.get(
    "/:id/projects",
    ...platformManageMiddleware,
    organizationController.getOrganizationProjects,
  );

  router.post(
    "/",
    ...platformManageMiddleware,
    createOrganizationValidator,
    organizationController.createOrganization,
  );

  router.patch(
    "/:id",
    ...platformManageMiddleware,
    updateOrganizationValidator,
    organizationController.updateOrganization,
  );

  router.patch(
    "/:organizationId/logo",
    ...logoManageMiddleware,
    uploadSingleFile,
    organizationController.updateLogo,
  );

  router.delete(
    "/:id",
    ...platformAdminMiddleware,
    organizationController.deleteOrganization,
  );

  return router;
};

export default createOrganizationRoutes;
