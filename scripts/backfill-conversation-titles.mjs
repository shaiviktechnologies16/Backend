import "dotenv/config";

import { AppDataSource } from "../src/database/datasource.js";
import { isSimpleConversationalMessage } from "../src/features/conversation/service/message-intent.service.js";

const limit = Math.min(Math.max(Number(process.env.TITLE_BACKFILL_LIMIT || 100), 1), 1000);
const delayMs = Math.max(Number(process.env.TITLE_BACKFILL_DELAY_MS || 750), 0);
const dryRun = process.env.TITLE_BACKFILL_DRY_RUN === "true";

const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function findMeaningfulPair(messages) {
  for (let index = 0; index < messages.length - 1; index += 1) {
    const user = messages[index];
    const assistant = messages[index + 1];
    if (
      user.role === "user" &&
      assistant.role === "assistant" &&
      !isSimpleConversationalMessage(user.content) &&
      String(user.content || "").replace(/[^\p{L}\p{N}]/gu, "").length >= 8 &&
      String(assistant.content || "").trim().length >= 20
    ) {
      return { user: user.content, assistant: assistant.content };
    }
  }
  return null;
}

async function main() {
  await AppDataSource.initialize();
  const { conversationService } = await import("../src/container/services.js");
  const conversationRepository = conversationService.conversationRepository;
  const messageRepository = conversationService.messageRepository;
  const titleService = conversationService.conversationTitleService;

  const entities = await AppDataSource.getRepository("Conversation").find({
    where: { title: "New Conversation" },
    order: { createdAt: "ASC" },
    take: limit,
  });

  let generated = 0;
  let skipped = 0;

  for (const entity of entities) {
    const conversation = conversationRepository.toDomain(entity);
    const messages = await messageRepository.findByConversationId(conversation.id);
    const pair = findMeaningfulPair(messages);

    if (!pair) {
      skipped += 1;
      continue;
    }

    if (!dryRun) {
      const title = await titleService.generate({
        conversation,
        userMessage: pair.user,
        assistantMessage: pair.assistant,
      });
      if (title) generated += 1;
    } else {
      generated += 1;
    }

    if (delayMs > 0) await sleep(delayMs);
  }

  console.log(
    `[ConversationTitleBackfill] processed=${entities.length} generated=${generated} skipped=${skipped} dryRun=${dryRun}`,
  );
  await AppDataSource.destroy();
}

main().catch(async (error) => {
  console.error("[ConversationTitleBackfill] failed:", error);
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
  process.exitCode = 1;
});
