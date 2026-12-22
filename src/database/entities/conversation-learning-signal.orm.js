import { EntitySchema } from "typeorm";

export const ConversationLearningSignalOrm = new EntitySchema({
  name: "ConversationLearningSignal",
  tableName: "conversation_learning_signals",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    organizationId: { name: "organization_id", type: "uuid" },
    projectId: { name: "project_id", type: "uuid" },
    agentId: { name: "agent_id", type: "uuid" },
    conversationId: { name: "conversation_id", type: "uuid" },
    messageId: { name: "message_id", type: "uuid", nullable: true },
    visitorIdHash: { name: "visitor_id_hash", type: "varchar", length: 64, nullable: true },
    rating: { type: "varchar", length: 16 },
    reason: { type: "varchar", length: 500, nullable: true },
    userMessage: { name: "user_message", type: "text", nullable: true },
    assistantMessage: { name: "assistant_message", type: "text", nullable: true },
    status: { type: "varchar", length: 20, default: "PENDING" },
    createdAt: { name: "created_at", type: "timestamptz", createDate: true },
    reviewedAt: { name: "reviewed_at", type: "timestamptz", nullable: true },
    reviewedBy: { name: "reviewed_by", type: "uuid", nullable: true },
  },
});
