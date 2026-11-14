import { Router } from "express";

export const createOrganizationEnquiriesRoutes = ({
  getOrganizationEnquiriesController,
  updateLeadStatusController,
  readMiddleware = [],
  updateMiddleware = [],
}) => {
  const router = Router();

  router.get(
    "/:organizationId/enquiries",
    ...readMiddleware,
    getOrganizationEnquiriesController.get,
  );

  router.patch(
    "/:organizationId/enquiries/:leadId/status",
    ...updateMiddleware,
    updateLeadStatusController.updateStatus,
  );

  router.patch(
    "/:organizationId/enquiries/:leadId",
    ...updateMiddleware,
    updateLeadStatusController.updateStatus,
  );

  return router;
};
