export class GetProjectKnowledgeSourcesUseCase {
  constructor({
    knowledgeSourceRepository,
    checkProjectAccessUseCase,
  }) {
    this.knowledgeSourceRepository = knowledgeSourceRepository;
    this.checkProjectAccessUseCase = checkProjectAccessUseCase;
  }

  async execute({ userId, projectId }) {
    await this.checkProjectAccessUseCase.execute({
      projectId,
      userId,
      allowOrganizationMember: true,
    });

    return this.knowledgeSourceRepository.findByProjectId(projectId);
  }
}
