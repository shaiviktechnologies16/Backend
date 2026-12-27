import crypto from "crypto";
import { AppError } from "../../../../../common/errors/AppError.js";
import { resolveFrontendBaseUrl } from "../../../../../common/utils/url-config.js";
import { passwordResetTemplate } from "../../../../notification/infrastructure/templates/password-reset.template.js";

const GENERIC_MESSAGE =
  "If an account exists for that email, a password reset link has been sent.";

export class RequestPasswordResetUseCase {
  constructor({
    adminAuthRepository,
    passwordResetTokenRepository,
    emailService,
    getPlatformConfigUseCase,
    tokenHashService,
    expiresMinutes = 60,
  }) {
    Object.assign(this, {
      adminAuthRepository,
      passwordResetTokenRepository,
      emailService,
      getPlatformConfigUseCase,
      tokenHashService,
      expiresMinutes,
    });
  }

  async execute({ email, portal = "WORKSPACE" }) {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      throw new AppError("A valid email address is required.", 400, "INVALID_EMAIL");
    }

    const user = await this.adminAuthRepository.findByEmail(normalizedEmail);
    if (!user || !user.isActive) return { message: GENERIC_MESSAGE };

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = this.tokenHashService.hash(rawToken);
    const expiresAt = new Date(Date.now() + this.expiresMinutes * 60 * 1000);

    await this.passwordResetTokenRepository.invalidateForUser(user.id);
    await this.passwordResetTokenRepository.create({
      userId: user.id,
      tokenHash,
      portal,
      expiresAt,
    });

    const configuredUrl = await this.getPlatformConfigUseCase.getValue("FRONTEND_URL");
    const platformName =
      (await this.getPlatformConfigUseCase.getValue("PLATFORM_NAME")) ||
      process.env.PLATFORM_NAME ||
      "Shaivik AI";
    const frontendUrl = resolveFrontendBaseUrl(configuredUrl);
    const resetUrl = `${frontendUrl}/admin/reset-password?token=${encodeURIComponent(rawToken)}&portal=${String(portal).toLowerCase()}`;
    const { subject, html } = passwordResetTemplate({
      resetUrl,
      userName: user.name,
      platformName,
      expiresMinutes: this.expiresMinutes,
    });

    try {
      await this.emailService.sendPasswordReset({ email: user.email, subject, html });
    } catch (error) {
      console.error("Password reset email delivery failed", error);
      throw new AppError("Unable to send the reset email right now.", 503, "EMAIL_DELIVERY_FAILED");
    }

    return { message: GENERIC_MESSAGE };
  }
}
