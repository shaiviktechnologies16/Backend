import { WebsiteCmsService } from "./application/website-cms.service.js";
import { WebsiteCmsController } from "./presentation/website-cms.controller.js";

export function createWebsiteCmsModule({ dataSource, organizationFeatureAccessRepository, uploadFileUseCase }) {
  const service = new WebsiteCmsService({ dataSource, organizationFeatureAccessRepository });
  return { service, controller: new WebsiteCmsController({ service, uploadFileUseCase }) };
}
