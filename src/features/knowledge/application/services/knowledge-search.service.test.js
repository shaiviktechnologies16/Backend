import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeSearchService } from "./knowledge-search.service.js";

function createSearchService({ embedding, providerError } = {}) {
  let searchOptions = null;
  const model = {
    id: "embedding-model-id",
    capability: "EMBEDDING",
    status: "ACTIVE",
    provider: "openai",
    model: "nvidia/nemotron-3-embed-1b:free",
  };
  const service = new KnowledgeSearchService({
    knowledgeChunkRepository: {
      async searchHybrid(options) {
        searchOptions = options;
        options.onRetrievalStatus({
          strategy: "vector",
          status: options.embedding ? "empty" : "unavailable",
          count: 0,
        });
        options.onRetrievalStatus({
          strategy: "full_text",
          status: "matched",
          count: 1,
        });
        return [{ id: "full-text-match" }];
      },
    },
    aiModelRepository: { findAll: async () => [model] },
    getPlatformConfigUseCase: {
      getValue: async (key) =>
        key === "AI_RAG_TOP_K" ? "4" : "0.73",
    },
    embeddingProviderFactory: {
      getProvider: () => ({
        embed: async () => {
          if (providerError) throw providerError;
          return [embedding];
        },
      }),
    },
  });

  return {
    service,
    getSearchOptions: () => searchOptions,
  };
}

test("uses the configured threshold and does not retry with a lower threshold", async () => {
  const { service, getSearchOptions } = createSearchService({
    embedding: Array(768).fill(0.25),
  });

  const results = await service.search({
    projectId: "project-a",
    query: "support",
  });

  assert.equal(results[0].id, "full-text-match");
  assert.equal(getSearchOptions().similarityThreshold, 0.73);
  assert.equal(getSearchOptions().embeddingModelId, "embedding-model-id");
});

test("empty vector results fall back to full-text without a low-threshold retry", async () => {
  const vectorCalls = [];
  const model = {
    id: "embedding-model-id",
    capability: "EMBEDDING",
    status: "ACTIVE",
    provider: "openai",
    model: "compatible-768-model",
  };
  const service = new KnowledgeSearchService({
    knowledgeChunkRepository: {
      searchSimilar: async (options) => {
        vectorCalls.push(options);
        return [];
      },
      searchFullText: async () => [{ id: "text-fallback" }],
    },
    aiModelRepository: { findAll: async () => [model] },
    getPlatformConfigUseCase: {
      getValue: async (key) =>
        key === "AI_RAG_TOP_K" ? "5" : "0.73",
    },
    embeddingProviderFactory: {
      getProvider: () => ({ embed: async () => [Array(768).fill(0.4)] }),
    },
  });

  const results = await service.search({
    projectId: "project-a",
    query: "support",
  });

  assert.equal(vectorCalls.length, 1);
  assert.equal(vectorCalls[0].similarityThreshold, 0.73);
  assert.equal(results[0].id, "text-fallback");
});

test("rejects incompatible query dimensions and uses the full-text path", async () => {
  const { service, getSearchOptions } = createSearchService({
    embedding: Array(2048).fill(0.25),
  });

  const results = await service.search({
    projectId: "project-a",
    query: "support",
  });

  assert.equal(results[0].id, "full-text-match");
  assert.equal(getSearchOptions().embedding, null);
  assert.equal(getSearchOptions().embeddingModelId, null);
});

test("provider errors are safely logged and fall back to full-text retrieval", async () => {
  const { service, getSearchOptions } = createSearchService({
    providerError: Object.assign(new Error("secret upstream detail"), {
      code: "UPSTREAM_FAILURE",
    }),
  });
  const originalWarn = console.warn;
  let warning;
  console.warn = (...args) => {
    warning = args;
  };

  try {
    const results = await service.search({
      projectId: "project-a",
      query: "support",
    });
    assert.equal(results[0].id, "full-text-match");
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(getSearchOptions().embedding, null);
  assert.ok(warning);
  assert.equal(JSON.stringify(warning).includes("secret upstream detail"), false);
});
