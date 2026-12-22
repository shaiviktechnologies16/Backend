import { Router } from "express";

import {
  chat,
  streamChat,
  getConversation,
  getConversations,
  getConversationMessages,
  updateConversationTitle,
  deleteConversation,
  sendAgentReply,
  toggleHandover,
  completeConversation,
  setAgentTyping,
  streamWorkspaceEvents,
  getLearningSignals,
  reviewLearningSignal,
} from "../controller/chat.controller.js";

export default function createChatRoutes({ middleware, checkProjectAccessUseCase }) {
  const router = Router();

  router.use(middleware);

  const requireRealtimeProjectAccess = async (req, res, next) => {
    const projectId =
      typeof req.query.projectId === "string" ? req.query.projectId.trim() : "";

    if (!projectId) {
      return res.status(400).json({
        success: false,
        message: "A project ID is required for the realtime stream.",
      });
    }

    if (!req.user?.id || !checkProjectAccessUseCase?.execute) {
      return res.status(401).json({
        success: false,
        message: "Project authorization is unavailable.",
      });
    }

    try {
      await checkProjectAccessUseCase.execute({
        projectId,
        userId: req.user.id,
      });
      req.realtimeProjectId = projectId;
      return next();
    } catch (error) {
      return next(error);
    }
  };

  router.post("/", chat);
  router.post("/stream", streamChat);
  router.get(
    "/stream/events",
    requireRealtimeProjectAccess,
    streamWorkspaceEvents,
  );

  router.get("/conversations", getConversations);
  router.get("/learning-signals", getLearningSignals);
  router.patch("/learning-signals/:signalId", reviewLearningSignal);
  router.get("/conversations/:conversationId", getConversation);
  router.get(
    "/conversations/:conversationId/messages",
    getConversationMessages,
  );

  router.post("/conversations/:conversationId/reply", sendAgentReply);
  router.post("/conversations/:conversationId/typing", setAgentTyping);
  router.patch("/conversations/:conversationId/handover", toggleHandover);
  router.post("/conversations/:conversationId/complete", completeConversation);

  router.patch("/conversations/:conversationId/title", updateConversationTitle);

  router.delete("/conversations/:conversationId", deleteConversation);

  return router;
}
