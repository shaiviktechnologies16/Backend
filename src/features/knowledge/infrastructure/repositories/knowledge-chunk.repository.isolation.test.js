import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeChunkRepositoryImpl } from "./knowledge-chunk.repository.impl.js";

test("vector and full-text searches are scoped to READY sources in the requested project", async () => {
  const calls = [];
  const repository = new KnowledgeChunkRepositoryImpl({
    getRepository() {
      return {
        query: async (sql, parameters) => {
          calls.push({ sql, parameters });
          return [];
        },
      };
    },
  });

  await repository.searchSimilar({
    projectId: "project-a",
    embeddingModelId: "embedding-model-a",
    embedding: Array(768).fill(0.1),
    similarityThreshold: 0.72,
  });
  await repository.searchFullText({
    projectId: "project-a",
    query: "support",
  });

  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.match(call.sql, /kc\.project_id = \$2/);
    assert.match(call.sql, /ks\.project_id = \$2/);
    assert.match(call.sql, /ks\.status = 'READY'/);
    assert.match(call.sql, /ks\.deleted_at IS NULL/);
    assert.ok(call.parameters.includes("project-a"));
  }
  assert.match(calls[0].sql, /embeddingModelId/);
  assert.equal(calls[0].parameters[4], "embedding-model-a");
});

test("text-only ingestion inserts chunks without referring to the vector column", async () => {
  let queryCall;
  const repository = new KnowledgeChunkRepositoryImpl({
    getRepository() {
      return {
        query: async (sql, parameters) => {
          queryCall = { sql, parameters };
          return [
            {
              id: "chunk-1",
              knowledgeSourceId: "source-1",
              projectId: "project-a",
              content: "Text-only searchable content",
              chunkIndex: 0,
              metadata: { indexMode: "FULL_TEXT" },
            },
          ];
        },
      };
    },
  });

  const saved = await repository.createMany([
    {
      knowledgeSourceId: "source-1",
      projectId: "project-a",
      content: "Text-only searchable content",
      chunkIndex: 0,
      metadata: { indexMode: "FULL_TEXT" },
    },
  ]);

  assert.match(queryCall.sql, /INSERT INTO knowledge_chunks/);
  assert.doesNotMatch(queryCall.sql, /embedding/i);
  assert.equal(queryCall.parameters.length, 5);
  assert.equal(saved[0].id, "chunk-1");
});
