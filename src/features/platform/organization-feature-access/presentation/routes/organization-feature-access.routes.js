import { Router } from "express";

export const createOrganizationFeatureAccessRoutes = ({
  organizationFeatureAccessController,
  readMiddleware = [],
  updateMiddleware = [],
}) => {
  const router = Router();

  router.get(
    "/organizations/:organizationId/features",
    ...readMiddleware,
    organizationFeatureAccessController.get.bind(
      organizationFeatureAccessController,
    ),
  );

  router.put(
    "/organizations/:organizationId/features",
    ...updateMiddleware,
    organizationFeatureAccessController.update.bind(
      organizationFeatureAccessController,
    ),
  );

  return router;
};
