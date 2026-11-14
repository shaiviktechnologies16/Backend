export class ExtractKnowledgeDocumentUseCase {
  constructor({ checkProjectAccessUseCase, documentExtractionService }) {
    this.checkProjectAccessUseCase = checkProjectAccessUseCase;
    this.documentExtractionService = documentExtractionService;
  }

  async execute({ userId, projectId, file }) {
    await this.checkProjectAccessUseCase.execute({ projectId, userId });
    const content = await this.documentExtractionService.extract(file);
    return {
      content,
      filename: file.originalname,
    };
  }
}
