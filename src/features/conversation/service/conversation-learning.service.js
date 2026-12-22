import crypto from "crypto";
import { AppDataSource } from "../../../database/datasource.js";
import { AppError } from "../../../common/errors/AppError.js";

const SENSITIVE = /(?:password|passcode|secret|token|api[_ -]?key|otp|recovery code)\s*[:=]?\s*\S+/gi;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /\b(?:\+?\d[\d\s().-]{7,}\d)\b/g;

const redact = (value, max = 6000) => String(value || "")
  .replace(SENSITIVE, "[REDACTED]")
  .replace(EMAIL, "[REDACTED_EMAIL]")
  .replace(PHONE, "[REDACTED_PHONE]")
  .slice(0, max);

const hashVisitor = (visitorId) => visitorId
  ? crypto.createHash("sha256").update(String(visitorId)).digest("hex")
  : null;

export class ConversationLearningService {
  constructor({ agentRepository, conversationRepository, messageRepository }) {
    this.agentRepository = agentRepository;
    this.conversationRepository = conversationRepository;
    this.messageRepository = messageRepository;
    this.repository = AppDataSource.getRepository("ConversationLearningSignal");
  }

  async recordPublicFeedback({ publicKey, conversationId, messageId, visitorId, rating, reason }) {
    const normalizedRating = String(rating || "").toUpperCase();
    if (!["POSITIVE", "NEGATIVE"].includes(normalizedRating)) {
      throw new AppError("Rating must be POSITIVE or NEGATIVE.", 400, "INVALID_FEEDBACK_RATING");
    }
    const agent = await this.agentRepository.findByPublicKey(publicKey);
    const conversation = await this.conversationRepository.findById(conversationId);
    if (!agent || !conversation || conversation.agentId !== agent.id || conversation.visitorId !== visitorId) {
      throw new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
    }
    const messages = await this.messageRepository.findByConversationId(conversationId);
    const targetIndex = messageId ? messages.findIndex((message) => message.id === messageId) : messages.length - 1;
    const target = targetIndex >= 0 ? messages[targetIndex] : null;
    if (messageId && !target) throw new AppError("Message not found.", 404, "MESSAGE_NOT_FOUND");
    const assistant = target?.role === "assistant" ? target : messages.slice(0, targetIndex + 1).reverse().find((message) => message.role === "assistant");
    const user = messages.slice(0, Math.max(targetIndex, 0) + 1).reverse().find((message) => message.role === "user");
    const saved = await this.repository.save(this.repository.create({
      organizationId: agent.project?.organizationId || null,
      projectId: conversation.projectId,
      agentId: conversation.agentId,
      conversationId: conversation.id,
      messageId: target?.id || null,
      visitorIdHash: hashVisitor(visitorId),
      rating: normalizedRating,
      reason: redact(reason, 500) || null,
      userMessage: redact(user?.content),
      assistantMessage: redact(assistant?.content),
    }));
    return { id: saved.id, status: saved.status, message: "Thanks — your feedback was recorded for review." };
  }

  async listPending(projectId, limit = 50) {
    return this.repository.find({ where: { projectId, status: "PENDING" }, order: { createdAt: "DESC" }, take: Math.min(Number(limit) || 50, 100) });
  }

  async reviewSignal({ projectId, signalId, status, reviewerId }) {
    const normalizedStatus = String(status || "").toUpperCase();
    if (!["APPROVED", "DISMISSED"].includes(normalizedStatus)) {
      throw new AppError("Status must be APPROVED or DISMISSED.", 400, "INVALID_LEARNING_REVIEW_STATUS");
    }
    const signal = await this.repository.findOne({ where: { id: signalId, projectId } });
    if (!signal) throw new AppError("Learning signal not found.", 404, "LEARNING_SIGNAL_NOT_FOUND");
    signal.status = normalizedStatus;
    signal.reviewedAt = new Date();
    signal.reviewedBy = reviewerId || null;
    await this.repository.save(signal);
    return signal;
  }
}
