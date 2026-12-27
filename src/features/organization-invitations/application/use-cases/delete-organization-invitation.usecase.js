import { AppError } from "../../../../common/errors/AppError.js";

export class DeleteOrganizationInvitationUseCase {
  constructor({
    organizationInvitationRepository,
    organizationInvitationPermissionRepository,
  }) {
    this.organizationInvitationRepository = organizationInvitationRepository;
    this.organizationInvitationPermissionRepository =
      organizationInvitationPermissionRepository;
  }

  async execute({ invitationId, organizationId }) {
    const invitation =
      await this.organizationInvitationRepository.findById(invitationId);

    if (!invitation || invitation.organizationId !== organizationId) {
      throw new AppError(
        "Invitation not found.",
        404,
        "INVITATION_NOT_FOUND",
      );
    }

    if (this.organizationInvitationPermissionRepository) {
      await this.organizationInvitationPermissionRepository.replacePermissions(
        invitation.id,
        [],
      );
    }

    await this.organizationInvitationRepository.delete(invitation.id);

    return {
      deleted: true,
      id: invitation.id,
    };
  }
}
