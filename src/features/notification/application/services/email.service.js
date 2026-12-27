import { organizationInvitationTemplate } from "../../infrastructure/templates/organization-invitation.template.js";
import { memberWelcomeTemplate } from "../../infrastructure/templates/welcome.template.js";
import envConfig from "../../../../config/env.config.js";
import { resolveFrontendBaseUrl } from "../../../../common/utils/url-config.js";

export class EmailService {
  constructor(emailProvider, getPlatformConfigUseCase) {
    this.emailProvider = emailProvider;
    this.getPlatformConfigUseCase = getPlatformConfigUseCase;
  }

  async #getConfigValue(key) {
    if (!this.getPlatformConfigUseCase?.getValue) return null;
    try {
      return await this.getPlatformConfigUseCase.getValue(key);
    } catch {
      return null;
    }
  }

  async sendOrganizationInvitation({
    email,
    organizationName,
    inviterName,
    invitationToken,
    role = "MEMBER",
  }) {
    const [
      frontendUrl,
      platformName,
      platformDescription,
      platformLogo,
      platformPrimaryColor,
    ] = await Promise.all([
      this.#getConfigValue("FRONTEND_URL"),
      this.#getConfigValue("PLATFORM_NAME"),
      this.#getConfigValue("PLATFORM_DESCRIPTION"),
      this.#getConfigValue("PLATFORM_LOGO"),
      this.#getConfigValue("PLATFORM_PRIMARY_COLOR"),
    ]);

    const baseFrontendUrl = resolveFrontendBaseUrl(frontendUrl);
    const invitationUrl = `${baseFrontendUrl}/invitation/accept?token=${invitationToken}`;

    const resolvedPlatformLogo = platformLogo
      ? /^https?:\/\//i.test(platformLogo)
        ? platformLogo
        : platformLogo.startsWith("/") && baseFrontendUrl
          ? `${baseFrontendUrl}${platformLogo}`
          : null
      : null;

    const { subject, html } = organizationInvitationTemplate({
      organizationName,
      inviterName,
      invitedEmail: email,
      invitationUrl,
      role,
      platformName: platformName || envConfig.platform.name || "Shaivik Technologies",
      platformDescription: platformDescription || "Workspace invitation",
      platformLogo: resolvedPlatformLogo,
      platformPrimaryColor,
    });

    return this.emailProvider.sendOrganizationInvitation({
      to: email,
      subject,
      html,
    });
  }

  async sendPasswordReset({ email, subject, html }) {
    return this.emailProvider.sendPasswordReset({
      to: email,
      subject,
      html,
    });
  }

  async sendWelcomeEmail({ email, organizationName, inviterName, role }) {
    const { subject, html } = memberWelcomeTemplate({
      organizationName,
      inviterName,
      role,
    });

    return this.emailProvider.sendWelcomeEmail({
      to: email,
      subject,
      html,
    });
  }
}
