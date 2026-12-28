import { AppError } from "../../../../../common/errors/AppError.js";
import { ADMIN_AUTH } from "../../domain/constants/admin-auth.constants.js";
import { AdminLoginResponseDto } from "../dto/admin-login-response.dto.js";
import envConfig from "../../../../../config/env.config.js";

export class AdminLoginUseCase {
  constructor({
    adminAuthRepository,
    passwordService,
    jwtService,
    tokenHashService,
    getUserPermissionsUseCase,
    organizationMemberRepository,
    organizationRepository,
    companyProfileRepository = null,
    adminSessionRepository,
    workspaceMemberPermissionRepository,
    rbacRepository,
    permissionRepository,
    adminTwoFactorService = null,
  }) {
    this.adminAuthRepository = adminAuthRepository;
    this.passwordService = passwordService;
    this.jwtService = jwtService;
    this.tokenHashService = tokenHashService;
    this.getUserPermissionsUseCase = getUserPermissionsUseCase;
    this.organizationMemberRepository = organizationMemberRepository;
    this.organizationRepository = organizationRepository;
    this.companyProfileRepository = companyProfileRepository;
    this.adminSessionRepository = adminSessionRepository;
    this.workspaceMemberPermissionRepository =
      workspaceMemberPermissionRepository;
    this.rbacRepository = rbacRepository;
    this.permissionRepository = permissionRepository;
    this.adminTwoFactorService = adminTwoFactorService;
  }

  async resolveOrganizationBranding(email, requestedOrganizationId = null) {
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      return null;
    }

    const admin = await this.adminAuthRepository.findByEmail(normalizedEmail);
    if (!admin || !admin.isActive) {
      return null;
    }

    const memberships = await this.organizationMemberRepository.findAllByUser(
      admin.id,
    );
    const organizationIds = memberships
      .filter((member) => ["OWNER", "ADMIN", "MEMBER"].includes(member.role))
      .map((member) => member.organizationId);
    const organizations = await this.organizationRepository.findByIds(
      organizationIds,
    );
    const activeOrganizations = organizations.filter(
      (organization) => organization.status === "ACTIVE",
    );

    const organization = requestedOrganizationId
      ? activeOrganizations.find(
          (candidate) => candidate.id === requestedOrganizationId,
        )
      : activeOrganizations.length === 1
        ? activeOrganizations[0]
        : null;

    if (!organization) {
      return null;
    }
    const companyProfile = this.companyProfileRepository
      ? await this.companyProfileRepository.findByOrganizationId(organization.id)
      : null;

    return {
      name: companyProfile?.companyName || organization.name,
      logo: companyProfile?.logo || organization.logo,
      primaryColor: companyProfile?.primaryColor || null,
      secondaryColor: companyProfile?.secondaryColor || null,
      accentColor: companyProfile?.accentColor || null,
      loginHeadlineLine1: companyProfile?.loginHeadlineLine1 ?? null,
      loginHeadlineLine2: companyProfile?.loginHeadlineLine2 ?? null,
      loginHeadlineHighlight: companyProfile?.loginHeadlineHighlight ?? null,
      loginDescription: companyProfile?.loginDescription ?? null,
      loginFeature1Title: companyProfile?.loginFeature1Title ?? null,
      loginFeature1Subtitle: companyProfile?.loginFeature1Subtitle ?? null,
      loginFeature2Title: companyProfile?.loginFeature2Title ?? null,
      loginFeature2Subtitle: companyProfile?.loginFeature2Subtitle ?? null,
      loginFeature3Title: companyProfile?.loginFeature3Title ?? null,
      loginFeature3Subtitle: companyProfile?.loginFeature3Subtitle ?? null,
      loginFeature1Icon: companyProfile?.loginFeature1Icon ?? null,
      loginFeature2Icon: companyProfile?.loginFeature2Icon ?? null,
      loginFeature3Icon: companyProfile?.loginFeature3Icon ?? null,
      loginCopyright: companyProfile
        ? `© ${new Date().getFullYear()} ${companyProfile.companyName || organization.name} All rights reserved.`
        : null,
    };
  }

  async execute(loginDto, sessionContext = {}) {
    loginDto.validate();

    const admin = await this.adminAuthRepository.findByEmail(loginDto.email);

    if (!admin) {
      throw new AppError(
        "Invalid email or password.",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    const passwordMatched = await this.passwordService.compare(
      loginDto.password,
      admin.passwordHash,
    );

    if (!passwordMatched) {
      throw new AppError(
        "Invalid email or password.",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    if (!admin.isActive) {
      throw new AppError(
        "Your account has been disabled. Contact administrator.",
        403,
        "ACCOUNT_DISABLED",
      );
    }

    const memberships = await this.organizationMemberRepository.findAllByUser(
      admin.id,
    );

    const isPlatformUser = admin.isPlatformAdmin();

    const workspaceRoles = ["OWNER", "ADMIN", "MEMBER"];

    const isWorkspaceUser = memberships.some((member) =>
      workspaceRoles.includes(member.role),
    );

    if (!isPlatformUser && !isWorkspaceUser) {
      throw new AppError(
        "You are not authorized to access the admin portal.",
        403,
        "ADMIN_ACCESS_REQUIRED",
      );
    }

    const portal = isPlatformUser ? "PLATFORM" : "WORKSPACE";

    // Step 1 of 2FA login: NEVER issue full session/access/refresh tokens until TOTP succeeds
    if (
      this.adminTwoFactorService &&
      (await this.adminTwoFactorService.isLoginTwoFactorRequired(admin.id))
    ) {
      const challengeToken = this.jwtService.generateTwoFactorChallengeToken({
        userId: admin.id,
        email: admin.email,
        portal,
        authTime: Math.floor(Date.now() / 1000),
      });
      return {
        success: true,
        message: "Two-factor authentication code required.",
        data: {
          requiresTwoFactor: true,
          challengeToken,
          challengeExpiresInSeconds: 300,
        },
      };
    }

    return this.#issueAuthenticatedSession(admin, sessionContext, memberships, portal);
  }

  async completeTwoFactorLogin({ challengeToken, code }, sessionContext = {}) {
    if (!this.adminTwoFactorService) {
      throw new AppError(
        "Two-factor authentication service is unavailable.",
        503,
        "TWO_FACTOR_UNAVAILABLE",
      );
    }

    let payload;
    try {
      payload = this.jwtService.verifyTwoFactorChallengeToken(challengeToken);
    } catch {
      throw new AppError(
        "Two-factor challenge is invalid or expired. Please sign in again.",
        401,
        "INVALID_TWO_FACTOR_CHALLENGE",
      );
    }

    if (await this.adminTwoFactorService.isChallengeConsumed(payload.jti)) {
      throw new AppError(
        "This two-factor challenge has already been used. Please sign in again.",
        401,
        "TWO_FACTOR_CHALLENGE_USED",
      );
    }

    const attempt = await this.adminTwoFactorService.recordChallengeAttempt(payload.jti);
    if (!attempt.allowed) {
      throw new AppError(
        "Too many failed verification attempts. Please sign in again.",
        429,
        "TOO_MANY_TWO_FACTOR_ATTEMPTS",
      );
    }

    const admin = await this.adminAuthRepository.findById(payload.userId);
    if (!admin) {
      throw new AppError("Invalid authentication challenge.", 401, "INVALID_TWO_FACTOR_CHALLENGE");
    }
    if (!admin.isActive) {
      throw new AppError(
        "Your account has been disabled. Contact administrator.",
        403,
        "ACCOUNT_DISABLED",
      );
    }
    if (!(await this.adminTwoFactorService.isEnabled(admin.id))) {
      throw new AppError(
        "Two-factor authentication is no longer enabled. Please sign in again.",
        401,
        "TWO_FACTOR_NOT_ENABLED",
      );
    }

    await this.adminTwoFactorService.verifyCodeOrRecovery(admin.id, code);

    const consumed = await this.adminTwoFactorService.consumeChallenge(payload.jti);
    if (!consumed) {
      throw new AppError(
        "This two-factor challenge has already been used. Please sign in again.",
        401,
        "TWO_FACTOR_CHALLENGE_USED",
      );
    }

    const memberships = await this.organizationMemberRepository.findAllByUser(admin.id);
    const portal = admin.isPlatformAdmin() ? "PLATFORM" : "WORKSPACE";
    return this.#issueAuthenticatedSession(
      admin,
      sessionContext,
      memberships,
      portal,
      payload.authTime ?? Math.floor(Date.now() / 1000),
    );
  }

  async #issueAuthenticatedSession(
    admin,
    sessionContext,
    memberships,
    portal,
    authTimeOverride = null,
  ) {
    const isPlatformUser = admin.isPlatformAdmin();

    let organizations = [];

    if (isPlatformUser) {
      organizations = await this.organizationRepository.findAll();
    } else {
      const organizationIds = memberships.map(
        (member) => member.organizationId,
      );

      organizations =
        await this.organizationRepository.findByIds(organizationIds);

      const activeOrganizations = organizations.filter(
        (organization) => organization.status === "ACTIVE",
      );

      if (activeOrganizations.length === 0) {
        throw new AppError(
          "Your organization is currently disabled. Contact your administrator.",
          403,
          "ORGANIZATION_DISABLED",
        );
      }
    }

    let permissions = [];

    if (admin.isSuperAdmin()) {
      permissions = await this.permissionRepository.findAll();
    } else if (isPlatformUser) {
      permissions = await this.getUserPermissionsUseCase.execute(admin.id);
    } else {
      const activeOrganizationIds = organizations
        .filter((organization) => organization.status === "ACTIVE")
        .map((organization) => organization.id);

      const activeMembership = memberships.find((membership) =>
        activeOrganizationIds.includes(membership.organizationId),
      );

      if (activeMembership?.role === "OWNER") {
        const role = await this.rbacRepository.getRoleByName("WORKSPACE_OWNER");

        if (role) {
          permissions = await this.rbacRepository.getPermissionsByRoleId(
            role.id,
          );
        }
      } else if (activeMembership) {
        permissions =
          await this.workspaceMemberPermissionRepository.getPermissions(
            activeMembership.id,
          );
      }
    }

    const organizationsResponse = organizations.map((organization) => {
      const membership = memberships.find(
        (member) => member.organizationId === organization.id,
      );

      return {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        role: isPlatformUser ? "PLATFORM" : membership?.role,
        status: organization.status,
      };
    });

    const effectivePlatformRole = admin.isPlatformAdmin()
      ? admin.isSuperAdmin()
        ? ADMIN_AUTH.ROLES.PLATFORM_ADMIN
        : ADMIN_AUTH.ROLES.PLATFORM_MANAGER
      : null;

    const authTime = authTimeOverride ?? Math.floor(Date.now() / 1000);
    const accessToken = await this.jwtService.generateAccessToken({
      userId: admin.id,
      email: admin.email,
      platformRole: effectivePlatformRole,
      authTime,
    });

    const refreshToken = await this.jwtService.generateRefreshToken({
      userId: admin.id,
      authTime,
    });

    const refreshTokenHash = this.tokenHashService.hash(refreshToken);

    await this.adminSessionRepository.create({
      userId: admin.id,
      refreshTokenHash,
      expiresAt: new Date(
        Date.now() + envConfig.jwt.refreshExpiresDays * 24 * 60 * 60 * 1000,
      ),
      userAgent: sessionContext.userAgent,
      ipAddress: sessionContext.ipAddress,
    });

    const adminForResponse = {
      ...admin,
      platformRole: effectivePlatformRole,
    };

    return new AdminLoginResponseDto({
      portal,
      accessToken,
      refreshToken,
      admin: adminForResponse,
      permissions: permissions.map((permission) => permission.permissionKey),
      organizations: organizationsResponse,
    });
  }
}
