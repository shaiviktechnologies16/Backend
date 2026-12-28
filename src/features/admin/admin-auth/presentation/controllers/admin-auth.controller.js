import { asyncHandler } from "../../../../../common/utils/asyncHandler.js";

import { AdminLoginDto } from "../../application/dto/admin-login.dto.js";
import {
  clearAuthCookies,
  clearTwoFactorChallengeCookie,
  getCookie,
  REFRESH_TOKEN_COOKIE,
  setAuthCookies,
  setTwoFactorChallengeCookie,
  TWO_FACTOR_CHALLENGE_COOKIE,
} from "../../../../../common/security/auth-cookie.js";

export class AdminAuthController {
  constructor({
    adminLoginUseCase,
    bootstrapAdminUseCase,
    createAdminUseCase,
    getAdminProfileUseCase,
    changePasswordUseCase,
    refreshTokenUseCase,
    logoutUseCase,
    getSessionsUseCase,
    logoutAllSessionsUseCase,
    revokeSessionUseCase,
    requestPasswordResetUseCase,
    resetPasswordUseCase,
  }) {
    this.adminLoginUseCase = adminLoginUseCase;
    this.bootstrapAdminUseCase = bootstrapAdminUseCase;
    this.createAdminUseCase = createAdminUseCase;
    this.getAdminProfileUseCase = getAdminProfileUseCase;
    this.changePasswordUseCase = changePasswordUseCase;
    this.refreshTokenUseCase = refreshTokenUseCase;
    this.logoutUseCase = logoutUseCase;
    this.getSessionsUseCase = getSessionsUseCase;
    this.logoutAllSessionsUseCase = logoutAllSessionsUseCase;
    this.revokeSessionUseCase = revokeSessionUseCase;
    this.requestPasswordResetUseCase = requestPasswordResetUseCase;
    this.resetPasswordUseCase = resetPasswordUseCase;
  }
  /**
   * First time platform setup.
   * Creates PLATFORM_ADMIN using ADMIN_SETUP_TOKEN
   */
  bootstrap = asyncHandler(async (req, res) => {
    const admin = await this.bootstrapAdminUseCase.execute(req.body);

    return res.status(201).json({
      success: true,
      message: "Super admin created successfully.",
      data: admin,
    });
  });

  forgotPassword = asyncHandler(async (req, res) => {
    const result = await this.requestPasswordResetUseCase.execute(req.body);
    return res.status(200).json({ success: true, message: result.message });
  });

  resetPassword = asyncHandler(async (req, res) => {
    const result = await this.resetPasswordUseCase.execute(req.body);
    return res.status(200).json({ success: true, message: result.message });
  });

  me = asyncHandler(async (req, res) => {
    const organizationId = req.headers["x-organization-id"] || null;
    const profile = await this.getAdminProfileUseCase.execute(
      req.user.id,
      organizationId,
    );

    return res.status(200).json({
      success: true,
      data: profile,
    });
  });

  /**
   * Existing PLATFORM_ADMIN creates admin users
   */
  createAdmin = asyncHandler(async (req, res) => {
    const admin = await this.createAdminUseCase.execute(req.body);

    return res.status(201).json({
      success: true,
      message: "Admin created successfully.",
      data: admin,
    });
  });

  /**
   * Admin login
   */
  login = asyncHandler(async (req, res) => {
    const dto = new AdminLoginDto(req.body);

    const result = await this.adminLoginUseCase.execute(dto, {
      userAgent: req.headers["user-agent"],
      ipAddress: req.ip,
    });

    if (result?.data?.requiresTwoFactor) {
      clearAuthCookies(res);
      setTwoFactorChallengeCookie(res, result.data.challengeToken);
      return res.status(200).json({
        success: true,
        message: result.message || "Two-factor authentication code required.",
        data: {
          requiresTwoFactor: true,
          challengeExpiresInSeconds: result.data.challengeExpiresInSeconds || 300,
        },
      });
    }

    clearTwoFactorChallengeCookie(res);
    setAuthCookies(res, result.data.accessToken, result.data.refreshToken);
    const safeData = { ...result.data };
    delete safeData.accessToken;
    delete safeData.refreshToken;

    return res.status(200).json({ ...result, data: safeData });
  });

  resolveOrganizationBranding = asyncHandler(async (req, res) => {
    const branding = await this.adminLoginUseCase.resolveOrganizationBranding(
      req.body?.email,
      req.body?.organizationId,
    );

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ success: true, data: branding });
  });

  verifyTwoFactorChallenge = asyncHandler(async (req, res) => {
    const challengeToken =
      getCookie(req, TWO_FACTOR_CHALLENGE_COOKIE) || req.body?.challengeToken || "";
    const result = await this.adminLoginUseCase.completeTwoFactorLogin(
      {
        challengeToken,
        code: req.body?.code,
      },
      {
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
      },
    );

    clearTwoFactorChallengeCookie(res);
    setAuthCookies(res, result.data.accessToken, result.data.refreshToken);
    const safeData = { ...result.data };
    delete safeData.accessToken;
    delete safeData.refreshToken;

    return res.status(200).json({ ...result, data: safeData });
  });
  /**
   * Change logged-in admin password
   */
  changePassword = asyncHandler(async (req, res) => {
    const result = await this.changePasswordUseCase.execute({
      userId: req.user.id,
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
    });

    return res.status(200).json({
      success: true,
      message: "Password changed successfully.",
      data: result,
    });
  });

  sessions = asyncHandler(async (req, res) => {
    const sessions = await this.getSessionsUseCase.execute(req.user.id);

    return res.status(200).json({
      success: true,
      data: sessions,
    });
  });

  async refreshToken(req, res, next) {
    try {
      const refreshToken = req.body?.refreshToken || getCookie(req, REFRESH_TOKEN_COOKIE);
      const result = await this.refreshTokenUseCase.execute(refreshToken);
      setAuthCookies(res, result.accessToken, result.refreshToken);

      return res.json({
        success: true,
        data: {},
      });
    } catch (error) {
      next(error);
    }
  }

  async logout(req, res, next) {
    try {
      const refreshToken = req.body?.refreshToken || getCookie(req, REFRESH_TOKEN_COOKIE);
      if (refreshToken) {
        await this.logoutUseCase.execute(refreshToken);
      }
      clearAuthCookies(res);

      return res.json({
        success: true,
        message: "Logout successful.",
      });
    } catch (error) {
      next(error);
    }
  }
  logoutAll = asyncHandler(async (req, res) => {
    const result = await this.logoutAllSessionsUseCase.execute(req.user.id);

    return res.json({
      success: true,
      message: result.message,
    });
  });
  revokeSession = asyncHandler(async (req, res) => {
    const result = await this.revokeSessionUseCase.execute({
      sessionId: req.params.sessionId,
      userId: req.user.id,
    });

    return res.json({
      success: true,
      message: result.message,
    });
  });
}
