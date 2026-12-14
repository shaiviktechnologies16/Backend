import test from "node:test";
import assert from "node:assert/strict";

import { ConversationTitleService } from "./conversation-title.service.js";

function createService({ title = "New Conversation", generatedTitle = "Website Pricing Inquiry" } = {}) {
  const updates = [];
  let providerCalls = 0;

  const service = new ConversationTitleService({
    conversationRepository: {
      async updateGeneratedTitleIfPlaceholder(id, nextTitle) {
        updates.push({ id, title: nextTitle });
        return title === "New Conversation";
      },
    },
    aiProviderFactory: {
      getProviderByName() {
        return {
          async chat() {
            providerCalls += 1;
            return { message: { content: generatedTitle } };
          },
        };
      },
    },
  });

  return { service, updates, getProviderCalls: () => providerCalls };
}

test("conversation title generation ignores greetings", async () => {
  const { service, getProviderCalls } = createService();

  await service.generate({
    conversation: { id: "conversation-1", projectId: "project-1", title: "New Conversation" },
    userMessage: "Hello",
    assistantMessage: "Hello! How can I help you today?",
  });

  assert.equal(getProviderCalls(), 0);
});

test("conversation title generation persists a sanitized AI title", async () => {
  const { service, updates, getProviderCalls } = createService({
    generatedTitle: '"Website Pricing Inquiry"',
  });

  await service.generate({
    conversation: { id: "conversation-2", projectId: "project-2", title: "New Conversation" },
    userMessage: "Can you explain your enterprise website pricing options?",
    assistantMessage: "We offer several plans based on scope, integrations, and support requirements.",
  });

  assert.equal(getProviderCalls(), 1);
  assert.deepEqual(updates, [
    { id: "conversation-2", title: "Website Pricing Inquiry" },
  ]);
});

test("conversation title generation does not overwrite a manual title", async () => {
  const { service, updates } = createService({ title: "My Support Request" });

  await service.generate({
    conversation: { id: "conversation-3", projectId: "project-3", title: "New Conversation" },
    userMessage: "I need help configuring the WhatsApp integration for our account.",
    assistantMessage: "I can help you configure the connection and verify the webhook settings.",
  });

  assert.deepEqual(updates, [{ id: "conversation-3", title: "Website Pricing Inquiry" }]);
});
