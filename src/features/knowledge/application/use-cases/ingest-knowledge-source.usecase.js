import { AppError } from "../../../../common/errors/AppError.js";
import { executeTransaction } from "../../../../database/transaction.js";
import {
  getActiveKnowledgeEmbeddingModel,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
  normalizeKnowledgeEmbedding,
} from "../services/knowledge-embedding.utils.js";
import { MAX_KNOWLEDGE_DOCUMENT_CHARACTERS } from "../services/knowledge-document-extraction.service.js";

export class IngestKnowledgeSourceUseCase {
  constructor({
    knowledgeSourceRepository,
    knowledgeChunkRepository,
    textChunkingService,
    checkProjectAccessUseCase,
    aiModelRepository,
    embeddingProviderFactory,
    transaction = executeTransaction,
  }) {
    this.knowledgeSourceRepository = knowledgeSourceRepository;
    this.knowledgeChunkRepository = knowledgeChunkRepository;
    this.textChunkingService = textChunkingService;
    this.checkProjectAccessUseCase = checkProjectAccessUseCase;
    this.aiModelRepository = aiModelRepository;
    this.embeddingProviderFactory = embeddingProviderFactory;
    this.transaction = transaction;
  }

  async execute({ userId, projectId, knowledgeSourceId }) {
    await this.checkProjectAccessUseCase.execute({
      projectId,
      userId,
    });

    const source =
      await this.knowledgeSourceRepository.findById(knowledgeSourceId);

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

    source.status = "PROCESSING";

    try {
      await this.knowledgeSourceRepository.update(source);

      if (!source.content?.trim()) {
        throw new AppError(
          "Knowledge source has no content to ingest.",
          400,
          "KNOWLEDGE_SOURCE_CONTENT_EMPTY",
        );
      }

      if (source.content.length > MAX_KNOWLEDGE_DOCUMENT_CHARACTERS) {
        throw new AppError(
          "Knowledge source text exceeds the 250,000 character processing limit.",
          413,
          "KNOWLEDGE_SOURCE_CONTENT_TOO_LARGE",
        );
      }

      const chunks = this.textChunkingService.chunk(source.content);

      if (!chunks.length) {
        throw new AppError(
          "Knowledge source did not produce searchable text chunks.",
          400,
          "KNOWLEDGE_SOURCE_CHUNKS_EMPTY",
        );
      }

      let embeddingModel = null;
      let normalizedEmbeddings = null;
      let warningCode = null;

      try {
        embeddingModel = getActiveKnowledgeEmbeddingModel(
          await this.aiModelRepository.findAll(),
        );

        if (!embeddingModel) {
          warningCode = "EMBEDDING_MODEL_NOT_CONFIGURED";
        } else if (embeddingModel.provider.toLowerCase() === "ollama") {
          warningCode = "EMBEDDING_PROVIDER_DISABLED";
        } else {
          const embeddingProvider = this.embeddingProviderFactory.getProvider(
            embeddingModel.provider.toLowerCase(),
          );
          const embeddings = await embeddingProvider.embed(
            chunks.map((chunk) => chunk.content),
            { model: embeddingModel.model },
          );

          if (!Array.isArray(embeddings) || embeddings.length !== chunks.length) {
            warningCode = "EMBEDDING_COUNT_MISMATCH";
          } else {
            const normalized = embeddings.map(normalizeKnowledgeEmbedding);
            if (normalized.some((embedding) => embedding === null)) {
              const dimensions = [
                ...new Set(
                  embeddings.map((embedding) =>
                    Array.isArray(embedding) || ArrayBuffer.isView(embedding)
                      ? embedding.length
                      : null,
                  ),
                ),
              ].slice(0, 5);
              warningCode = "EMBEDDING_DIMENSION_MISMATCH";
              console.warn("[KNOWLEDGE INGESTION VECTOR DISABLED]", {
                knowledgeSourceId: source.id,
                embeddingModelId: embeddingModel.id,
                dimensions,
                expectedDimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
                warningCode,
              });
            } else {
              normalizedEmbeddings = normalized;
            }
          }
        }
      } catch (embeddingError) {
        warningCode = getSafeErrorCode(embeddingError);
      }

      if (!normalizedEmbeddings && warningCode) {
        console.warn("[KNOWLEDGE INGESTION VECTOR DISABLED]", {
          knowledgeSourceId: source.id,
          embeddingModelId: embeddingModel?.id || null,
          warningCode,
        });
      }

      let indexMode = normalizedEmbeddings ? "HYBRID" : "FULL_TEXT";
      let chunkEntities = buildChunkEntities({
        source,
        chunks,
        embeddings: normalizedEmbeddings,
        embeddingModelId: embeddingModel?.id,
        indexMode,
      });
      source.metadata = withKnowledgeIndexMetadata(source.metadata, {
        mode: indexMode,
        warningCode,
      });

      let result;
      try {
        result = await this.persistChunks(source, chunkEntities);
      } catch (error) {
        if (indexMode !== "HYBRID" || !isMissingEmbeddingColumn(error)) {
          throw error;
        }

        warningCode = "EMBEDDING_COLUMN_NOT_AVAILABLE";
        indexMode = "FULL_TEXT";
        normalizedEmbeddings = null;
        chunkEntities = buildChunkEntities({
          source,
          chunks,
          embeddings: null,
          embeddingModelId: null,
          indexMode,
        });
        source.metadata = withKnowledgeIndexMetadata(source.metadata, {
          mode: indexMode,
          warningCode,
        });
        console.warn("[KNOWLEDGE INGESTION VECTOR DISABLED]", {
          knowledgeSourceId: source.id,
          warningCode,
        });
        result = await this.persistChunks(source, chunkEntities);
      }

      return result;
    } catch (error) {
      source.status = "FAILED";
      source.metadata = withKnowledgeIndexMetadata(source.metadata, {
        mode: "FAILED",
        errorCode: getSafeErrorCode(error),
      });
      console.error("[KNOWLEDGE INGESTION FAILED]", {
        knowledgeSourceId: source.id,
        errorCode: getSafeErrorCode(error),
      });

      try {
        await this.knowledgeSourceRepository.update(source);
      } catch (statusError) {
        console.error("[KNOWLEDGE INGESTION STATUS UPDATE FAILED]", {
          knowledgeSourceId: source.id,
          status: "FAILED",
          errorCode: getSafeErrorCode(statusError),
        });
      }

      throw error;
    }
  }

  async persistChunks(source, chunkEntities) {
    return this.transaction(async (queryRunner) => {
      const manager = queryRunner.manager;

      await this.knowledgeChunkRepository.deleteByKnowledgeSourceId(
        source.id,
        manager,
      );

      await this.knowledgeChunkRepository.createMany(chunkEntities, manager);

      source.status = "READY";

      return this.knowledgeSourceRepository.update(source, manager);
    });
  }
}

function buildChunkEntities({
  source,
  chunks,
  embeddings,
  embeddingModelId,
  indexMode,
}) {
  return chunks.map((chunk, index) => ({
    knowledgeSourceId: source.id,
    projectId: source.projectId,
    content: chunk.content,
    chunkIndex: chunk.chunkIndex,
    metadata: {
      sourceType: source.type,
      indexMode,
      ...(embeddingModelId ? { embeddingModelId } : {}),
    },
    ...(embeddings ? { embedding: embeddings[index] } : {}),
  }));
}

function withKnowledgeIndexMetadata(metadata, indexMetadata) {
  const current =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? metadata
      : {};
  const previousIndexMetadata =
    current._knowledgeIndex && typeof current._knowledgeIndex === "object"
      ? current._knowledgeIndex
      : {};

  return {
    ...current,
    _knowledgeIndex: {
      ...previousIndexMetadata,
      ...indexMetadata,
    },
  };
}

function isMissingEmbeddingColumn(error) {
  const candidates = [error, error?.driverError, error?.cause];
  return candidates.some((candidate) => {
    const code = candidate?.code || candidate?.driverError?.code;
    const message =
      candidate?.message || candidate?.driverError?.message || "";
    return code === "42703" && /\bembedding\b/i.test(message);
  });
}

function getSafeErrorCode(error) {
  const code = error?.errorCode || error?.code;
  return typeof code === "string" && /^[A-Z0-9_-]{1,80}$/i.test(code)
    ? code
    : "KNOWLEDGE_INGESTION_ERROR";
}
