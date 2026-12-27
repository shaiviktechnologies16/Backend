import crypto from "crypto";

import { AppError } from "../../../../common/errors/AppError.js";
import envConfig from "../../../../config/env.config.js";
import { OrganizationInvitationEntity } from "../../domain/entities/organization-invitation.entity.js";
import { InvitationStatus } from "../../domain/constants/invitation-status.js";
import { OrganizationRole } from "../../../organization/domain/constants/organization-role.js";

export class ResendOrganizationInvitationUseCase {
  constructor({
    dataSource,
    organizationRepository,
    organizationInvitationRepository,
    organizationInvitationPermissionRepository,
    userRepository,
    emailService,
    getPlatformConfigUseCase,
  }) {
    this.dataSource = dataSource;
    this.organizationRepository = organizationRepository;
    this.organizationInvitationRepository = organizationInvitationRepository;
    this.organizationInvitationPermissionRepository =
      organizationInvitationPermissionRepository;
    this.userRepository = userRepository;
    this.emailService = emailService;
    this.getPlatformConfigUseCase = getPlatformConfigUseCase;
  }

  async execute({ invitationId, organizationId, requestedBy }) {
    if (!this.emailService) {
      throw new AppError(
        "Email service is unavailable.",
        503,
        "EMAIL_SERVICE_UNAVAILABLE",
      );
    }

    const organization =
      await this.organizationRepository.findById(organizationId);
    if (!organization) {
      throw new AppError(
        "Organization not found.",
        404,
        "ORGANIZATION_NOT_FOUND",
      );
    }

    const runInTx = async (manager) => {
      const existing = await this.organizationInvitationRepository.findById(
        invitationId,
        manager,
      );

      if (!existing || existing.organizationId !== organizationId) {
        throw new AppError(
          "Invitation not found.",
          404,
          "INVITATION_NOT_FOUND",
        );
      }

      if (existing.status === InvitationStatus.ACCEPTED) {
        throw new AppError(
          "This invitation has already been accepted.",
          409,
          "INVITATION_ALREADY_ACCEPTED",
        );
      }

      if (existing.status === InvitationStatus.REVOKED) {
        throw new AppError(
          "This invitation has been revoked and cannot be resent.",
          409,
          "INVITATION_REVOKED",
        );
      }

      const now = new Date();
      const normalizedEmail = String(existing.email || "").trim().toLowerCase();

      // Fetch any existing permissions assigned to the original invitation
      const existingPermissions = this.organizationInvitationPermissionRepository
        ? await this.organizationInvitationPermissionRepository.getPermissions(
            existing.id,
            manager,
          )
        : [];
      const permissionIds = existingPermissions.map((p) => p.id).filter(Boolean);

      // Block the original invitation (and any other PENDING invites for the same org + email) as EXPIRED
      const allOrgInvitations = this.organizationInvitationRepository
        .findAllByOrganizationId
        ? await this.organizationInvitationRepository.findAllByOrganizationId(
            organizationId,
            manager,
          )
        : [existing];

      const toExpire = allOrgInvitations.filter(
        (inv) =>
          inv.id === existing.id ||
          (inv.status === InvitationStatus.PENDING &&
            String(inv.email || "").trim().toLowerCase() === normalizedEmail),
      );

      for (const inv of toExpire) {
        inv.status = InvitationStatus.EXPIRED;
        inv.expiresAt = now;
        inv.updatedAt = now;
        await this.organizationInvitationRepository.update(inv, manager);
      }

      // Create a brand-new invitation row with a fresh token and 7-day expiry
      const newInvitation = new OrganizationInvitationEntity({
        organizationId,
        email: normalizedEmail,
        role: existing.role,
        token: crypto.randomBytes(32).toString("hex"),
        status: InvitationStatus.PENDING,
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        createdBy: requestedBy || existing.createdBy,
        createdAt: now,
        updatedAt: now,
      });

      const created = await this.organizationInvitationRepository.create(
        newInvitation,
        manager,
      );

      if (
        permissionIds.length > 0 &&
        this.organizationInvitationPermissionRepository
      ) {
        await this.organizationInvitationPermissionRepository.replacePermissions(
          created.id,
          permissionIds,
          manager,
        );
      }

      return { created, expiredInvitationId: existing.id };
    };

    const { created, expiredInvitationId } = this.dataSource?.transaction
      ? await this.dataSource.transaction(runInTx)
      : await runInTx(null);

    let platformName = null;
    try {
      platformName = this.getPlatformConfigUseCase
        ? await this.getPlatformConfigUseCase.getValue("PLATFORM_NAME")
        : null;
    } catch {
      platformName = null;
    }

    let inviterName =
      platformName || envConfig.platform.name || "Shaivik Technologies";
    if (
      created.role !== OrganizationRole.OWNER &&
      requestedBy &&
      this.userRepository?.findById
    ) {
      const inviter = await this.userRepository.findById(requestedBy);
      if (inviter?.name) {
        inviterName = inviter.name;
      }
    }

    await this.emailService.sendOrganizationInvitation({
      email: created.email,
      organizationName: organization.name,
      inviterName,
      invitationToken: created.token,
      role: created.role,
    });

    return {
      id: created.id,
      expiredInvitationId,
      organizationId: created.organizationId,
      email: created.email,
      role: created.role,
      status: created.status,
      expiresAt: created.expiresAt,
      acceptedAt: created.acceptedAt,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };
  }
}
