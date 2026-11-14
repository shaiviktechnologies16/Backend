import { AppError } from "../../../../common/errors/AppError.js";
import {
  getActiveKnowledgeEmbeddingModel,
  normalizeKnowledgeEmbedding,
} from "./knowledge-embedding.utils.js";

export class KnowledgeSearchService {
  constructor({
    knowledgeChunkRepository,
    aiModelRepository,
    getPlatformConfigUseCase,
    embeddingProviderFactory,
  }) {
    this.knowledgeChunkRepository = knowledgeChunkRepository;
    this.aiModelRepository = aiModelRepository;
    this.getPlatformConfigUseCase = getPlatformConfigUseCase;
    this.embeddingProviderFactory = embeddingProviderFactory;
  }

  async search({ projectId, query, limit }) {
    if (!projectId) {
      throw new AppError("Project ID is required.", 400, "PROJECT_ID_REQUIRED");
    }

    if (!query?.trim()) {
      throw new AppError(
        "Search query is required.",
        400,
        "SEARCH_QUERY_REQUIRED",
      );
    }

    const configuredTopK = Number(
      await this.getPlatformConfigUseCase.getValue("AI_RAG_TOP_K"),
    );

    const configuredThresholdValue =
      await this.getPlatformConfigUseCase.getValue(
        "AI_RAG_SIMILARITY_THRESHOLD",
      );
    const configuredSimilarityThreshold = Number(configuredThresholdValue);

    const topK =
      Number.isInteger(configuredTopK) && configuredTopK > 0
        ? configuredTopK
        : 5;

    const similarityThreshold =
      configuredThresholdValue !== null &&
      configuredThresholdValue !== undefined &&
      Number.isFinite(configuredSimilarityThreshold) &&
      configuredSimilarityThreshold >= 0 &&
      configuredSimilarityThreshold <= 1
        ? configuredSimilarityThreshold
        : 0.3;

    let embeddingModel = null;
    let queryEmbedding = null;
    let vectorStatus = "unavailable";

    try {
      embeddingModel = getActiveKnowledgeEmbeddingModel(
        await this.aiModelRepository.findAll(),
      );
    } catch (error) {
      vectorStatus = "model_lookup_failed";
      console.warn("[RAG VECTOR RETRIEVAL]", {
        status: vectorStatus,
        errorCode: getSafeErrorCode(error),
      });
    }

    // The production provider uses OpenAI-compatible embeddings; Ollama remains disabled here.
    if (embeddingModel && embeddingModel.provider.toLowerCase() !== "ollama") {
      try {
        const provider = this.embeddingProviderFactory.getProvider(
          embeddingModel.provider.toLowerCase(),
        );
        const embeddingStartedAt = Date.now();
        const [emb] = await provider.embed([query.trim()], {
          model: embeddingModel.model,
        });
        queryEmbedding = normalizeKnowledgeEmbedding(emb);
        vectorStatus = queryEmbedding ? "ready" : "incompatible_dimensions";
        console.log("[RAG QUERY EMBEDDING]", {
          durationMs: Date.now() - embeddingStartedAt,
          modelId: embeddingModel.id,
          model: embeddingModel.model,
          dimensions: Array.isArray(emb) || ArrayBuffer.isView(emb)
            ? emb.length
            : null,
          status: vectorStatus,
        });
      } catch (error) {
        vectorStatus = "provider_failed";
        console.warn("[RAG QUERY EMBEDDING]", {
          status: vectorStatus,
          provider: embeddingModel.provider,
          modelId: embeddingModel.id,
          errorCode: getSafeErrorCode(error),
        });
      }
    } else if (embeddingModel?.provider?.toLowerCase() === "ollama") {
      vectorStatus = "provider_disabled";
    } else if (vectorStatus !== "model_lookup_failed") {
      vectorStatus = "model_unavailable";
    }

    const searchStartedAt = Date.now();
    let results = [];
    const retrievalStatuses = [];
    const recordRetrievalStatus = (status) => {
      retrievalStatuses.push(status);
    };

    try {
      if (typeof this.knowledgeChunkRepository.searchHybrid === "function") {
        results = await this.knowledgeChunkRepository.searchHybrid({
          projectId,
          embedding: queryEmbedding,
          embeddingModelId: queryEmbedding ? embeddingModel.id : null,
          query: query.trim(),
          limit: limit ?? topK,
          similarityThreshold,
          onRetrievalStatus: recordRetrievalStatus,
        });
      } else {
        const retrievalErrors = [];
        let vectorResults = [];
        let textResults = [];

        if (queryEmbedding && this.knowledgeChunkRepository.searchSimilar) {
          try {
            vectorResults = await this.knowledgeChunkRepository.searchSimilar({
              projectId,
              embedding: queryEmbedding,
              embeddingModelId: embeddingModel.id,
              limit: limit ?? topK,
              similarityThreshold,
            });
            recordRetrievalStatus({
              strategy: "vector",
              status: vectorResults.length ? "matched" : "empty",
              count: vectorResults.length,
            });
          } catch (error) {
            retrievalErrors.push(error);
            recordRetrievalStatus({
              strategy: "vector",
              status: "failed",
              errorCode: getSafeErrorCode(error),
            });
          }
        } else {
          recordRetrievalStatus({ strategy: "vector", status: vectorStatus });
        }

        if (this.knowledgeChunkRepository.searchFullText) {
          try {
            textResults = await this.knowledgeChunkRepository.searchFullText({
              projectId,
              query: query.trim(),
              limit: limit ?? topK,
            });
            recordRetrievalStatus({
              strategy: "full_text",
              status: textResults.length ? "matched" : "empty",
              count: textResults.length,
            });
          } catch (error) {
            retrievalErrors.push(error);
            recordRetrievalStatus({
              strategy: "full_text",
              status: "failed",
              errorCode: getSafeErrorCode(error),
            });
          }
        }

        if (
          retrievalErrors.length &&
          !vectorResults.length &&
          !textResults.length
        ) {
          throw new AppError(
            "Knowledge retrieval is unavailable.",
            503,
            "KNOWLEDGE_RETRIEVAL_FAILED",
          );
        }
        results = vectorResults.length ? vectorResults : textResults;
      }
    } catch (error) {
      console.error("[RAG RETRIEVAL FAILED]", {
        projectId,
        vectorStatus,
        strategies: retrievalStatuses,
        errorCode: getSafeErrorCode(error),
      });
      if (error instanceof AppError) throw error;
      throw new AppError(
        "Knowledge retrieval is unavailable.",
        503,
        "KNOWLEDGE_RETRIEVAL_FAILED",
      );
    }

    const failedStrategies = retrievalStatuses.filter(
      (status) => status.status === "failed",
    );
    if (failedStrategies.length && results.length === 0) {
      console.warn("[RAG RETRIEVAL FAILED]", {
        projectId,
        vectorStatus,
        strategies: retrievalStatuses,
        resultCount: 0,
      });
      throw new AppError(
        "Knowledge retrieval is unavailable.",
        503,
        "KNOWLEDGE_RETRIEVAL_FAILED",
      );
    }
    const retrievalEvent = failedStrategies.length
      ? console.warn
      : console.log;
    retrievalEvent("[RAG RETRIEVAL]", {
      projectId,
      durationMs: Date.now() - searchStartedAt,
      resultCount: results.length,
      chunkIds: results.map((result) => result.id).filter(Boolean),
      limit: limit ?? topK,
      similarityThreshold,
      vectorStatus,
      strategies: retrievalStatuses,
    });

    return results;
  }
}

function getSafeErrorCode(error) {
  const code = error?.errorCode || error?.code;
  return typeof code === "string" && /^[A-Z0-9_-]{1,80}$/i.test(code)
    ? code
    : "RETRIEVAL_ERROR";
}
