import { asyncHandler } from "../../../../../common/utils/asyncHandler.js";

export class WorkspaceSettingsController {
  constructor({ getWorkspaceSettingsUseCase, updateWorkspaceSettingsUseCase, organizationDataExportService, organizationBackupService }) {
    this.getWorkspaceSettingsUseCase = getWorkspaceSettingsUseCase;

    this.updateWorkspaceSettingsUseCase = updateWorkspaceSettingsUseCase;
    this.organizationDataExportService = organizationDataExportService;
    this.organizationBackupService = organizationBackupService;
  }

  get = asyncHandler(async (req, res) => {
    const organizationId = req.context.organization.id;

    const result =
      await this.getWorkspaceSettingsUseCase.execute(organizationId);

    res.status(200).json({
      success: true,
      data: result,
    });
  });

  update = asyncHandler(async (req, res) => {
    const organizationId = req.context.organization.id;

    const requesterRole = req.context.membership.role;

    const result = await this.updateWorkspaceSettingsUseCase.execute(
      organizationId,
      req.body,
      requesterRole,
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  });

  exportOrganizationData = asyncHandler(async (req, res) => {
    const role = String(req.context.membership?.role || "").toUpperCase();
    if (role !== "OWNER" && role !== "ADMIN") {
      return res.status(403).json({
        success: false,
        error: { code: "FORBIDDEN", message: "Only organization admins can export organization data." },
      });
    }

    const download = await this.organizationDataExportService.createDownload(
      req.context.organization.id,
      req.query.format || "json",
    );
    return this.sendDownload(res, download);
  });

  exportPlatformOrganizationData = asyncHandler(async (req, res) => {
    const download = await this.organizationDataExportService.createDownload(
      req.params.organizationId,
      req.query.format || "json",
    );
    return this.sendDownload(res, download);
  });

  getBackupManagement = asyncHandler(async (req, res) => {
    const role = String(req.context.membership?.role || "").toUpperCase();
    if (role !== "OWNER" && role !== "ADMIN") return this.forbiddenBackupAccess(res);
    const data = await this.organizationBackupService.getManagement(req.context.organization.id);
    return res.status(200).json({ success: true, data });
  });

  updateBackupSchedule = asyncHandler(async (req, res) => {
    const role = String(req.context.membership?.role || "").toUpperCase();
    if (role !== "OWNER" && role !== "ADMIN") return this.forbiddenBackupAccess(res);
    if (typeof req.body.enabled !== "boolean") {
      return res.status(400).json({ success: false, error: { code: "BACKUP_SCHEDULE_INVALID", message: "enabled must be a boolean." } });
    }
    const data = await this.organizationBackupService.setSchedule(req.context.organization.id, req.body.enabled);
    return res.status(200).json({ success: true, data });
  });

  platformGetBackupManagement = asyncHandler(async (req, res) => {
    const data = await this.organizationBackupService.getManagement(req.params.organizationId);
    return res.status(200).json({ success: true, data });
  });

  platformUpdateBackupSchedule = asyncHandler(async (req, res) => {
    if (typeof req.body.enabled !== "boolean") {
      return res.status(400).json({ success: false, error: { code: "BACKUP_SCHEDULE_INVALID", message: "enabled must be a boolean." } });
    }
    const data = await this.organizationBackupService.setSchedule(req.params.organizationId, req.body.enabled);
    return res.status(200).json({ success: true, data });
  });

  downloadStoredBackup = asyncHandler(async (req, res) => {
    if (req.context?.organization?.id) {
      const role = String(req.context.membership?.role || "").toUpperCase();
      if (role !== "OWNER" && role !== "ADMIN") return this.forbiddenBackupAccess(res);
    }
    const organizationId = req.context?.organization?.id || req.params.organizationId;
    const download = await this.organizationBackupService.download(organizationId, req.params.backupId);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Disposition", `attachment; filename="${download.filename}"`);
    res.setHeader("X-Backup-Checksum", download.checksum || "");
    return res.status(200).send(download.body);
  });

  forbiddenBackupAccess(res) {
    return res.status(403).json({ success: false, error: { code: "FORBIDDEN", message: "Only organization admins can manage backups." } });
  }

  sendDownload(res, download) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", download.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${download.filename}"`);
    return res.status(200).send(download.body);
  }
}
