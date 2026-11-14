import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeChunkRepositoryImpl } from "./knowledge-chunk.repository.impl.js";
import { expandKnowledgeSearchQuery } from "../../application/services/knowledge-query-expansion.util.js";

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
    assert.match(call.sql, /kc\.project_id = \$\d+/);
    assert.match(call.sql, /ks\.project_id = \$\d+/);
    assert.match(call.sql, /ks\.status = 'READY'/);
    assert.match(call.sql, /ks\.deleted_at IS NULL/);
    assert.ok(call.parameters.includes("project-a"));
  }
  assert.match(calls[0].sql, /embeddingModelId/);
  assert.equal(calls[0].parameters[4], "embedding-model-a");
});

test("short contact questions expand to safe full-text synonym terms", async () => {
  let queryCall;
  const repository = new KnowledgeChunkRepositoryImpl({
    getRepository() {
      return {
        query: async (sql, parameters) => {
          queryCall = { sql, parameters };
          return [];
        },
      };
    },
  });

  await repository.searchFullText({
    projectId: "project-a",
    query: "provide mobile number",
    limit: 5,
  });

  assert.equal(queryCall.parameters[0], "provide mobile number");
  assert.match(queryCall.parameters[1], /'mobile'/);
  assert.match(queryCall.parameters[1], /'phone'/);
  assert.match(queryCall.parameters[1], /'contact'/);
  assert.equal(queryCall.parameters[2], "project-a");
  assert.equal(queryCall.parameters[3], 5);
  assert.match(queryCall.sql, /to_tsvector\('english', kc\.content\) @@ search_query\.exact_query/);
  assert.match(queryCall.sql, /to_tsvector\('english', kc\.content\) @@ search_query\.expanded_query/);
  assert.match(queryCall.sql, /ks\.status = 'READY'/);
  assert.match(queryCall.sql, /ks\.deleted_at IS NULL/);
});

test("query expansion keeps SQL operators out of user-controlled terms", () => {
  const expanded = expandKnowledgeSearchQuery("mobile'); DROP TABLE agents; --");

  assert.doesNotMatch(expanded, /[;()]/);
  assert.match(expanded, /'mobile'/);
  assert.match(expanded, /'phone'/);
});

test("common contact, support, website, and ownership phrasings expand consistently", () => {
  const cases = [
    ["What is your mobile number?", "'phone'"],
    ["Provide mobile number", "'contact'"],
    ["What is the contact number?", "'mobile'"],
    ["How can I call Shaivik Technologies?", "'phone'"],
    ["What is your phone number?", "'mobile'"],
    ["Give me your contact details.", "'telephone'"],
    ["How can I contact support?", "'help'"],
    ["What is your support email?", "'mail'"],
    ["What is the website?", "'url'"],
    ["Who owns Shaivik Technologies?", "'founder'"],
  ];

  for (const [question, expectedTerm] of cases) {
    assert.ok(
      expandKnowledgeSearchQuery(question)?.includes(expectedTerm),
      `Expected ${question} to expand with ${expectedTerm}`,
    );
  }

  assert.doesNotMatch(expandKnowledgeSearchQuery("What is your support email?"), /'phone'/);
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
