import { ProjectContextEntity } from "../../domain/entities/project-context.entity.js";
import { ContextErrors } from "../../domain/constants/context-errors.js";
import { AppError } from "../../../../../common/errors/AppError.js";

export class ResolveProjectContextUseCase {
  constructor({
    projectRepository,
    projectMemberRepository,
    organizationMemberRepository,
  }) {
    this.projectRepository = projectRepository;
    this.projectMemberRepository = projectMemberRepository;
    this.organizationMemberRepository = organizationMemberRepository;
  }

  async execute(userId, projectId, organizationId) {
    const project = await this.projectRepository.findById(projectId);

    if (!project) {
      throw new AppError(
        "Project not found.",
        404,
        ContextErrors.PROJECT_CONTEXT_NOT_FOUND,
      );
    }

    if (organizationId && project.organizationId !== organizationId) {
      throw new AppError(
        "Project does not belong to this organization.",
        403,
        ContextErrors.PROJECT_CONTEXT_NOT_FOUND,
      );
    }

    const membership = await this.projectMemberRepository.findByProjectAndUser(
      projectId,
      userId,
    );

    const organizationMembership = membership ||
      (this.organizationMemberRepository
        ? await this.organizationMemberRepository.findByOrganizationAndUser(
            project.organizationId,
            userId,
          )
        : null);

    if (!organizationMembership) {
      throw new AppError(
        "Project access denied.",
        403,
        ContextErrors.PROJECT_CONTEXT_NOT_FOUND,
      );
    }

    return new ProjectContextEntity({
      id: project.id,
      name: project.name,
      status: project.status,
      organizationId: project.organizationId,
      role: organizationMembership.role,
    });
  }
}
