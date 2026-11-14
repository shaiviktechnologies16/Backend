import test from "node:test";
import assert from "node:assert/strict";
import { IngestKnowledgeSourceUseCase } from "./ingest-knowledge-source.usecase.js";

const model = {
  id: "embedding-model-768",
  capability: "EMBEDDING",
  status: "ACTIVE",
  provider: "openai",
  model: "compatible-768-model",
};

function setupIngestion(embedding) {
  const source = {
    id: "source-1",
    projectId: "project-1",
    type: "document",
    content: "A useful knowledge source with searchable content.",
    status: "PENDING",
  };
  const savedStatuses = [];
  let deletedChunks = false;
  let createdChunks = null;
  let transactionCalls = 0;

  const useCase = new IngestKnowledgeSourceUseCase({
    knowledgeSourceRepository: {
      findById: async () => source,
      update: async (value) => {
        savedStatuses.push(value.status);
        return value;
      },
    },
    knowledgeChunkRepository: {
      deleteByKnowledgeSourceId: async () => {
        deletedChunks = true;
      },
      createMany: async (chunks) => {
        createdChunks = chunks;
      },
    },
    textChunkingService: {
      chunk: (content) => [{ content, chunkIndex: 0 }],
    },
    checkProjectAccessUseCase: { execute: async () => {} },
    aiModelRepository: { findAll: async () => [model] },
    embeddingProviderFactory: {
      getProvider: () => ({ embed: async () => [embedding] }),
    },
    transaction: async (callback) => {
      transactionCalls += 1;
      return callback({ manager: {} });
    },
  });

  return {
    useCase,
    source,
    savedStatuses,
    wasDeleted: () => deletedChunks,
    getCreatedChunks: () => createdChunks,
    wasTransactionCalled: () => transactionCalls > 0,
    getTransactionCalls: () => transactionCalls,
  };
}

test("marks a source READY only after valid embeddings and chunk writes", async () => {
  const fixture = setupIngestion(Array(768).fill(0.5));
  const result = await fixture.useCase.execute({
    userId: "user-1",
    projectId: "project-1",
    knowledgeSourceId: "source-1",
  });

  assert.equal(result.status, "READY");
  assert.deepEqual(fixture.savedStatuses, ["PROCESSING", "READY"]);
  assert.equal(fixture.wasDeleted(), true);
  assert.equal(
    fixture.getCreatedChunks()[0].metadata.embeddingModelId,
    model.id,
  );
});

test("uses full-text indexing when vector dimensions do not match", async () => {
  const fixture = setupIngestion(Array(2048).fill(0.5));

  const result = await fixture.useCase.execute({
    userId: "user-1",
    projectId: "project-1",
    knowledgeSourceId: "source-1",
  });

  assert.equal(result.status, "READY");
  assert.equal(fixture.source.metadata._knowledgeIndex.mode, "FULL_TEXT");
  assert.equal(
    fixture.source.metadata._knowledgeIndex.warningCode,
    "EMBEDDING_DIMENSION_MISMATCH",
  );
  assert.deepEqual(fixture.savedStatuses, ["PROCESSING", "READY"]);
  assert.equal(fixture.wasTransactionCalled(), true);
  assert.equal(fixture.wasDeleted(), true);
  assert.equal("embedding" in fixture.getCreatedChunks()[0], false);
  assert.equal(fixture.getCreatedChunks()[0].metadata.indexMode, "FULL_TEXT");
});

test("keeps ingestion usable when the embedding provider is unavailable", async () => {
  const fixture = setupIngestion(Array(768).fill(0.5));
  fixture.useCase.embeddingProviderFactory = {
    getProvider: () => ({
      embed: async () => {
        throw Object.assign(new Error("private upstream details"), {
          errorCode: "EMBEDDING_PROVIDER_UNAVAILABLE",
        });
      },
    }),
  };

  const result = await fixture.useCase.execute({
    userId: "user-1",
    projectId: "project-1",
    knowledgeSourceId: "source-1",
  });

  assert.equal(result.status, "READY");
  assert.equal(fixture.source.metadata._knowledgeIndex.mode, "FULL_TEXT");
  assert.equal(
    fixture.source.metadata._knowledgeIndex.warningCode,
    "EMBEDDING_PROVIDER_UNAVAILABLE",
  );
  assert.equal("embedding" in fixture.getCreatedChunks()[0], false);
});

test("retries as full-text when the database has no embedding column", async () => {
  const fixture = setupIngestion(Array(768).fill(0.5));
  const chunkRepository = fixture.useCase.knowledgeChunkRepository;
  const createMany = chunkRepository.createMany;
  const attempts = [];

  chunkRepository.createMany = async (chunks) => {
    attempts.push(chunks);
    if (chunks[0].embedding) {
      const error = new Error('column "embedding" does not exist');
      error.code = "42703";
      throw error;
    }
    return createMany(chunks);
  };

  const result = await fixture.useCase.execute({
    userId: "user-1",
    projectId: "project-1",
    knowledgeSourceId: "source-1",
  });

  assert.equal(result.status, "READY");
  assert.equal(fixture.getTransactionCalls(), 2);
  assert.equal(attempts.length, 2);
  assert.equal(Boolean(attempts[0][0].embedding), true);
  assert.equal("embedding" in attempts[1][0], false);
  assert.equal(fixture.source.metadata._knowledgeIndex.mode, "FULL_TEXT");
  assert.equal(
    fixture.source.metadata._knowledgeIndex.warningCode,
    "EMBEDDING_COLUMN_NOT_AVAILABLE",
  );
});
