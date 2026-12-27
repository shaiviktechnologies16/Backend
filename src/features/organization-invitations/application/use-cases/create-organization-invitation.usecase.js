import crypto from "crypto";

import { AppError } from "../../../../common/errors/AppError.js";
import envConfig from "../../../../config/env.config.js";
import { OrganizationInvitationEntity } from "../../domain/entities/organization-invitation.entity.js";
import { InvitationStatus } from "../../domain/constants/invitation-status.js";

export class CreateOrganizationInvitationUseCase {
  constructor({
    organizationRepository,
    organizationMemberRepository,
    organizationInvitationRepository,
    organizationInvitationPermissionRepository,
    userRepository,
    emailService,
    getPlatformConfigUseCase,
  }) {
    this.organizationRepository = organizationRepository;
    this.organizationMemberRepository = organizationMemberRepository;
    this.organizationInvitationRepository = organizationInvitationRepository;
    this.organizationInvitationPermissionRepository =
      organizationInvitationPermissionRepository;
    this.userRepository = userRepository;
    this.emailService = emailService;
    this.getPlatformConfigUseCase = getPlatformConfigUseCase;
  }

  async execute({
    organizationId,
    email,
    role,
    createdBy,
    permissionIds = [],
  }) {
    const organization =
      await this.organizationRepository.findById(organizationId);

    if (!organization) {
      throw new AppError(
        "Organization not found.",
        404,
        "ORGANIZATION_NOT_FOUND",
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (
      this.userRepository?.findByEmail &&
      this.organizationMemberRepository?.findByOrganizationAndUser
    ) {
      const existingUser = await this.userRepository.findByEmail(normalizedEmail);
      if (existingUser) {
        const existingMember =
          await this.organizationMemberRepository.findByOrganizationAndUser(
            organizationId,
            existingUser.id,
          );
        if (existingMember) {
          throw new AppError(
            "This user is already a member of this organization.",
            409,
            "MEMBER_ALREADY_EXISTS",
          );
        }
      }
    }

    const existingInvitation =
      await this.organizationInvitationRepository.findPendingByOrganizationAndEmail(
        organizationId,
        normalizedEmail,
      );

    if (
      existingInvitation &&
      (!existingInvitation.expiresAt ||
        new Date() <= new Date(existingInvitation.expiresAt))
    ) {
      throw new AppError(
        "A pending invitation already exists for this email.",
        409,
        "INVITATION_ALREADY_EXISTS",
      );
    }

    const token = crypto.randomBytes(32).toString("hex");

    const invitation = new OrganizationInvitationEntity({
      organizationId,
      email: normalizedEmail,
      role,
      token,
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdBy,
    });

    const createdInvitation =
      await this.organizationInvitationRepository.create(invitation);

    if (
      permissionIds.length > 0 &&
      this.organizationInvitationPermissionRepository
    ) {
      await this.organizationInvitationPermissionRepository.replacePermissions(
        createdInvitation.id,
        permissionIds,
      );
    }

    if (this.emailService?.sendOrganizationInvitation) {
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
      if (createdBy && this.userRepository?.findById) {
        const inviter = await this.userRepository.findById(createdBy);
        if (inviter?.name) {
          inviterName = inviter.name;
        }
      }

      await this.emailService.sendOrganizationInvitation({
        email: normalizedEmail,
        organizationName: organization.name,
        inviterName,
        invitationToken: createdInvitation.token,
        role,
      });
    }

    return {
      id: createdInvitation.id,
      organizationId: createdInvitation.organizationId,
      email: createdInvitation.email,
      role: createdInvitation.role,
      status: createdInvitation.status,
      expiresAt: createdInvitation.expiresAt,
      acceptedAt: createdInvitation.acceptedAt,
      createdAt: createdInvitation.createdAt,
      updatedAt: createdInvitation.updatedAt,
    };
  }
}
