import { InvitationStatus } from "../../domain/constants/invitation-status.js";

export class ListOrganizationInvitationsUseCase {
  constructor({ organizationInvitationRepository }) {
    this.organizationInvitationRepository = organizationInvitationRepository;
  }

  async execute(organizationId) {
    const invitations =
      await this.organizationInvitationRepository.findAllByOrganizationId(
        organizationId,
      );

    const now = Date.now();

    return invitations.map((invitation) => {
      const expiresTime = invitation.expiresAt
        ? new Date(invitation.expiresAt).getTime()
        : null;
      const isExpired =
        invitation.status === InvitationStatus.PENDING &&
        expiresTime !== null &&
        Number.isFinite(expiresTime) &&
        now > expiresTime;

      return {
        id: invitation.id,
        organizationId: invitation.organizationId,
        email: invitation.email,
        role: invitation.role,
        status: isExpired ? InvitationStatus.EXPIRED : invitation.status,
        expiresAt: invitation.expiresAt,
        acceptedAt: invitation.acceptedAt,
        createdAt: invitation.createdAt,
        updatedAt: invitation.updatedAt,
      };
    });
  }
}
