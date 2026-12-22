import { AppError } from "../../../../../common/errors/AppError.js";

export class ResetPasswordUseCase {
  constructor({
    adminAuthRepository,
    passwordResetTokenRepository,
    passwordService,
    adminSessionRepository,
    tokenHashService,
  }) {
    Object.assign(this, {
      adminAuthRepository,
      passwordResetTokenRepository,
      passwordService,
      adminSessionRepository,
      tokenHashService,
    });
  }

  async execute({ token, newPassword }) {
    if (!token || typeof token !== "string") {
      throw new AppError("This password reset link is invalid.", 400, "INVALID_RESET_TOKEN");
    }
    if (!newPassword || String(newPassword).length < 8) {
      throw new AppError("Password must be at least 8 characters.", 400, "WEAK_PASSWORD");
    }

    const resetToken = await this.passwordResetTokenRepository.findValid(
      this.tokenHashService.hash(token),
    );
    if (!resetToken || resetToken.expiresAt <= new Date() || !resetToken.user?.id) {
      throw new AppError("This password reset link is invalid or expired.", 400, "INVALID_RESET_TOKEN");
    }

    // Atomically consume the token before changing the password.  Without
    // this claim step two concurrent requests could both validate the same
    // unused token and each perform a password reset.
    const consumed = await this.passwordResetTokenRepository.consume(resetToken.id);
    if (!consumed) {
      throw new AppError("This password reset link is invalid or expired.", 400, "INVALID_RESET_TOKEN");
    }

    const passwordHash = await this.passwordService.hash(newPassword);
    await this.adminAuthRepository.updatePassword(resetToken.user.id, passwordHash);
    await this.adminSessionRepository.deleteByUserId(resetToken.user.id);

    return { message: "Password reset successfully. You can now sign in." };
  }
}
