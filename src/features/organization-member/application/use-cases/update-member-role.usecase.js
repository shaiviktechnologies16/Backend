import { AppError } from "../../../../common/errors/AppError.js";

export class UpdateMemberRoleUseCase {
  constructor(organizationRepository, organizationMemberRepository) {
    this.organizationRepository = organizationRepository;
    this.organizationMemberRepository = organizationMemberRepository;
  }

  async execute({ organizationId, userId, role }) {
    const organization = await this.organizationRepository.findById(
      organizationId,
    );

    if (!organization) {
      throw new AppError(
        "Organization not found.",
        404,
        "ORGANIZATION_NOT_FOUND",
      );
    }

    if (role === "OWNER") {
      throw new AppError(
        "The owner role cannot be assigned through member role updates.",
        400,
        "OWNER_ROLE_ASSIGNMENT_NOT_ALLOWED",
      );
    }

    const member =
      await this.organizationMemberRepository.findByOrganizationAndUser(
        organization.id,
        userId,
      );

    if (!member) {
      throw new AppError("Organization member not found.", 404);
    }

    if (organization.ownerId === userId || member.role === "OWNER") {
      throw new AppError("Organization owner's role cannot be updated.", 400);
    }

    if (member.role === role) {
      throw new AppError("Member already has the selected role.", 409);
    }

    return await this.organizationMemberRepository.updateRole(member.id, role);
  }
}
