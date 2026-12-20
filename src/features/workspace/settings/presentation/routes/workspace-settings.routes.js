import { Router } from "express";

export function createWorkspaceSettingsRoutes({
  workspaceSettingsController,
  middleware,
}) {
  const router = Router();

  router.get("/", ...middleware, workspaceSettingsController.get);

  router.put("/", ...middleware, workspaceSettingsController.update);

  router.get("/export", ...middleware, workspaceSettingsController.exportOrganizationData);

  router.get("/backups/schedule", ...middleware, workspaceSettingsController.getBackupManagement);
  router.put("/backups/schedule", ...middleware, workspaceSettingsController.updateBackupSchedule);
  router.get("/backups/:backupId/download", ...middleware, workspaceSettingsController.downloadStoredBackup);

  return router;
}
