import { AppError } from "../../../../../common/errors/AppError.js";

export class GetAdminProfileUseCase {
  constructor({
    adminAuthRepository,
    getUserPermissionsUseCase,
    organizationMemberRepository,
    workspaceMemberPermissionRepository,
    rbacRepository,
  }) {
    this.adminAuthRepository = adminAuthRepository;
    this.getUserPermissionsUseCase = getUserPermissionsUseCase;
    this.organizationMemberRepository = organizationMemberRepository;
    this.workspaceMemberPermissionRepository =
      workspaceMemberPermissionRepository;
    this.rbacRepository = rbacRepository;
  }

  async execute(userId, organizationId = null) {
    const admin = await this.adminAuthRepository.findById(userId);

    if (!admin) {
      throw new AppError("Admin not found.", 404, "ADMIN_NOT_FOUND");
    }

    if (!admin.isActive) {
      throw new AppError(
        "Your account has been disabled. Contact administrator.",
        403,
        "ACCOUNT_DISABLED",
      );
    }

    let permissions;

    if (admin.platformRole === "PLATFORM_ADMIN" ||
        admin.platformRole === "PLATFORM_MANAGER") {
      permissions = await this.getUserPermissionsUseCase.execute(userId);
    } else if (organizationId) {
      const membership =
        await this.organizationMemberRepository.findByOrganizationAndUser(
          organizationId,
          userId,
        );

      if (!membership) {
        throw new AppError(
          "You are not a member of this organization.",
          403,
          "ORGANIZATION_ACCESS_DENIED",
        );
      }

      if (membership.role === "OWNER") {
        const ownerRole = await this.rbacRepository.getRoleByName(
          "WORKSPACE_OWNER",
        );
        permissions = ownerRole
          ? await this.rbacRepository.getPermissionsByRoleId(ownerRole.id)
          : [];
      } else {
        permissions =
          await this.workspaceMemberPermissionRepository.getPermissions(
            membership.id,
          );
      }
    } else {
      permissions = await this.getUserPermissionsUseCase.execute(userId);
    }

    return {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      platformRole: admin.platformRole,
      isActive: admin.isActive,
      permissions: permissions.map((permission) => permission.permissionKey),
    };
  }
}
