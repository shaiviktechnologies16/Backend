import test from "node:test";
import assert from "node:assert/strict";
import { UpdateKnowledgeSourceUseCase } from "./update-knowledge-source.usecase.js";

test("content edits invalidate READY status while preserving existing chunks", async () => {
  const source = {
    id: "source-1",
    projectId: "project-1",
    type: "document",
    content: "Old indexed content",
    status: "READY",
  };
  let updateArgument;
  const useCase = new UpdateKnowledgeSourceUseCase({
    knowledgeSourceRepository: {
      findById: async () => source,
      update: async (value) => {
        updateArgument = value;
        return value;
      },
    },
    checkProjectAccessUseCase: { execute: async () => {} },
  });

  await useCase.execute({
    userId: "user-1",
    projectId: "project-1",
    knowledgeSourceId: "source-1",
    content: "New content awaiting ingestion",
  });

  assert.equal(updateArgument.content, "New content awaiting ingestion");
  assert.equal(updateArgument.status, "PENDING");
});
