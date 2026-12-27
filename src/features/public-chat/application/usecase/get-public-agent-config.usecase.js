import { AppError } from "../../../../common/errors/AppError.js";

const DEFAULT_PLATFORM_NAME = "Shaivik Technologies";

export class GetPublicAgentConfigUseCase {
  constructor({
    agentRepository,
    getPublicOrganizationUseCase,
    organizationFeatureAccessRepository = null,
    getPlatformConfigUseCase = null,
  }) {
    this.agentRepository = agentRepository;
    this.getPublicOrganizationUseCase = getPublicOrganizationUseCase;
    this.organizationFeatureAccessRepository =
      organizationFeatureAccessRepository;
    this.getPlatformConfigUseCase = getPlatformConfigUseCase;
  }

  async #resolveBranding(organization) {
    let platformName = DEFAULT_PLATFORM_NAME;
    if (this.getPlatformConfigUseCase?.getValue) {
      try {
        const configuredName =
          await this.getPlatformConfigUseCase.getValue("PLATFORM_NAME");
        if (typeof configuredName === "string" && configuredName.trim()) {
          platformName = configuredName.trim();
        }
      } catch {
        platformName = DEFAULT_PLATFORM_NAME;
      }
    }

    let whiteLabelBranding = false;
    if (this.organizationFeatureAccessRepository?.isEnabled) {
      try {
        whiteLabelBranding = Boolean(
          await this.organizationFeatureAccessRepository.isEnabled(
            organization.id,
            "WHITE_LABEL_BRANDING",
          ),
        );
      } catch {
        whiteLabelBranding = false;
      }
    }

    return {
      platformName,
      whiteLabelBranding,
      brandingName:
        whiteLabelBranding && organization?.name
          ? organization.name
          : platformName,
    };
  }

  async execute(publicKey) {
    const agent = await this.agentRepository.findByPublicKey(publicKey);

    if (!agent) {
      throw new AppError(
        "Agent not found, please contact administration.",
        404,
        "PUBLIC_AGENT_NOT_FOUND",
      );
    }

    const organization = await this.getPublicOrganizationUseCase.execute(
      agent.project.organizationId,
    );
    const branding = await this.#resolveBranding(organization);

    return {
      id: agent.id,
      projectId: agent.projectId,
      organizationId: agent.project.organizationId,
      name: agent.name,
      description: agent.description,
      companyName: organization.name,
      companyLogo: organization.logo ?? null,
      platformName: branding.platformName,
      whiteLabelBranding: branding.whiteLabelBranding,
      brandingName: branding.brandingName,
      widgetConfig: agent.widgetConfig ?? {},
    };
  }

  async executeByAgentId(agentId) {
    const agent = await this.agentRepository.findById(agentId);

    if (!agent) {
      throw new AppError(
        "Agent not found, please contact administration.",
        404,
        "PUBLIC_AGENT_NOT_FOUND",
      );
    }

    // This endpoint is unauthenticated because it is used by public embeds.
    // Never expose configuration for a private agent just because its UUID is
    // discoverable elsewhere in the application.
    if (agent.visibility !== "PUBLIC" || !agent.publicKey) {
      throw new AppError(
        "Agent is not publicly accessible.",
        403,
        "AGENT_NOT_PUBLIC",
      );
    }

    const organization = await this.getPublicOrganizationUseCase.execute(
      agent.project.organizationId,
    );
    const branding = await this.#resolveBranding(organization);

    return {
      id: agent.id,
      projectId: agent.projectId,
      organizationId: agent.project.organizationId,
      name: agent.name,
      description: agent.description,
      companyName: organization.name,
      companyLogo: organization.logo ?? null,
      platformName: branding.platformName,
      whiteLabelBranding: branding.whiteLabelBranding,
      brandingName: branding.brandingName,
      widgetConfig: agent.widgetConfig ?? {},
    };
  }
}
