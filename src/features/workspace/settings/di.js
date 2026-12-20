import { WorkspaceSettingsRepositoryImpl } from "./infrastructure/repositories/workspace-settings.repository.impl.js";

import { GetWorkspaceSettingsUseCase } from "./application/use-cases/get-workspace-settings.usecase.js";
import { UpdateWorkspaceSettingsUseCase } from "./application/use-cases/update-workspace-settings.usecase.js";

import { WorkspaceSettingsController } from "./presentation/controllers/workspace-settings.controller.js";
import { OrganizationDataExportService } from "../../organization/application/organization-data-export.service.js";
import { OrganizationBackupService } from "../../organization/application/organization-backup.service.js";

export function createWorkspaceSettingsModule({
  dataSource,
  contextMiddleware,
}) {
  const workspaceSettingsRepository = new WorkspaceSettingsRepositoryImpl(
    dataSource,
  );
  const organizationDataExportService = new OrganizationDataExportService(dataSource);
  const organizationBackupService = new OrganizationBackupService({ dataSource, organizationDataExportService });

  const getWorkspaceSettingsUseCase = new GetWorkspaceSettingsUseCase({
    workspaceSettingsRepository,
  });

  const updateWorkspaceSettingsUseCase = new UpdateWorkspaceSettingsUseCase({
    workspaceSettingsRepository,
  });

  const workspaceSettingsController = new WorkspaceSettingsController({
    getWorkspaceSettingsUseCase,
    updateWorkspaceSettingsUseCase,
    organizationDataExportService,
    organizationBackupService,
  });

  return {
    workspaceSettingsRepository,
    getWorkspaceSettingsUseCase,
    updateWorkspaceSettingsUseCase,
    organizationDataExportService,
    organizationBackupService,
    workspaceSettingsController,
    contextMiddleware,
  };
}
