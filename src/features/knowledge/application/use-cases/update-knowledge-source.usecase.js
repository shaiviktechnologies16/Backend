import { AppError } from "../../../../common/errors/AppError.js";

export class UpdateKnowledgeSourceUseCase {
  constructor({
    knowledgeSourceRepository,
    checkProjectAccessUseCase,
  }) {
    this.knowledgeSourceRepository = knowledgeSourceRepository;
    this.checkProjectAccessUseCase = checkProjectAccessUseCase;
  }

  async execute({
    userId,
    projectId,
    knowledgeSourceId,
    name,
    type,
    sourceUrl,
    filePath,
    content,
    metadata,
  }) {
    await this.checkProjectAccessUseCase.execute({
      projectId,
      userId,
    });

    const source = await this.knowledgeSourceRepository.findById(
      knowledgeSourceId,
    );

    if (!source) {
      throw new AppError(
        "Knowledge source not found.",
        404,
        "KNOWLEDGE_SOURCE_NOT_FOUND",
      );
    }

    if (source.projectId !== projectId) {
      throw new AppError(
        "Knowledge source does not belong to this project.",
        403,
        "KNOWLEDGE_SOURCE_PROJECT_MISMATCH",
      );
    }

    const retrievalContentChanged =
      (type !== undefined && type.trim() !== source.type) ||
      (sourceUrl !== undefined && sourceUrl !== source.sourceUrl) ||
      (filePath !== undefined && filePath !== source.filePath) ||
      (content !== undefined && content !== source.content);

    if (name !== undefined) {
      if (!name?.trim()) {
        throw new AppError(
          "Knowledge source name cannot be empty.",
          400,
          "KNOWLEDGE_SOURCE_NAME_INVALID",
        );
      }

      source.name = name.trim();
    }

    if (type !== undefined) {
      if (!type?.trim()) {
        throw new AppError(
          "Knowledge source type cannot be empty.",
          400,
          "KNOWLEDGE_SOURCE_TYPE_INVALID",
        );
      }

      source.type = type.trim();
    }

    if (sourceUrl !== undefined) {
      source.sourceUrl = sourceUrl;
    }

    if (filePath !== undefined) {
      source.filePath = filePath;
    }

    if (content !== undefined) {
      source.content = content;
    }

    if (metadata !== undefined) {
      source.metadata = metadata;
    }

    if (retrievalContentChanged) {
      source.status = "PENDING";
    }

    return this.knowledgeSourceRepository.update(source);
  }
}
