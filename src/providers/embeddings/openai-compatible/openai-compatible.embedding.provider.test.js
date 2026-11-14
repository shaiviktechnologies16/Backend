import test from "node:test";
import assert from "node:assert/strict";
import { OpenAICompatibleEmbeddingProvider } from "./openai-compatible.embedding.provider.js";

test("OpenAI-compatible embedding requests are batched and returned in input order", async () => {
  const batches = [];
  const provider = new OpenAICompatibleEmbeddingProvider({
    getPlatformApiKeyValueUseCase: {
      execute: async (name) => {
        assert.equal(name, "openai");
        return "test-key";
      },
    },
    clientFactory: (options) => {
      assert.equal(options.apiKey, "test-key");
      return {
        embeddings: {
          create: async ({ model, input }) => {
            batches.push({ model, input });
            const offset = batches.length === 1 ? 0 : 32;
            return {
              data: input
                .map((_, index) => ({
                  index,
                  embedding: [offset + index],
                }))
                .reverse(),
            };
          },
        },
      };
    },
  });

  const inputs = Array.from({ length: 33 }, (_, index) => `chunk ${index}`);
  const embeddings = await provider.embed(inputs, {
    model: "nvidia/nemotron-3-embed-1b:free",
  });

  assert.equal(batches.length, 2);
  assert.equal(batches[0].input.length, 32);
  assert.equal(batches[1].input.length, 1);
  assert.equal(batches[0].model, "nvidia/nemotron-3-embed-1b:free");
  assert.deepEqual(embeddings[0], [0]);
  assert.deepEqual(embeddings[31], [31]);
  assert.deepEqual(embeddings[32], [32]);
});
