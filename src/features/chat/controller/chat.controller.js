import { asyncHandler } from "../../../common/utils/asyncHandler.js";
import { AppError } from "../../../common/errors/AppError.js";
import { Logger } from "../../../common/utils/logger.js";
import { writeEvent } from "../../../common/utils/sse.js";

import { conversationService, conversationLearningService, projectMemberModule } from "../../../container/services.js";

import { ChatRequest } from "../dto/chat.request.js";
import { ChatResponse } from "../dto/chat.response.js";
import { UpdateConversationTitleDto } from "../dto/update-conversation-title.dto.js";

import { workspaceRealtimeEmitter } from "../../../common/utils/workspace-event-emitter.js";

export const chat = asyncHandler(async (req, res) => {
  const request = ChatRequest.from(req.body);

  Logger.info("Chat request received", {
    endpoint: "/chat",
  });

  const { conversationId, reply, sources } =
    await conversationService.sendMessage(
      req.user.id,
      request.conversationId,
      request.message,
      request.agentId,
      request.projectId,
    );

  const response = ChatResponse.from({
    reply,
    conversationId,
    sources,
  });

  res.status(200).json({
    success: true,
    data: response,
  });
});

export const streamChat = asyncHandler(async (req, res) => {
  const request = ChatRequest.from(req.body);

  console.log("[ChatDebug] incoming projectId:", request.projectId);
  console.log("[ChatDebug] conversationId:", request.conversationId);
  console.log("[ChatDebug] stream started");

  Logger.info("Stream chat request received", {
    endpoint: "/chat/stream",
  });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  if (res.flushHeaders) {
    res.flushHeaders();
  }

  const abortController = new AbortController();

  res.on("close", () => {
    console.log("[ChatDebug] SSE connection closed");
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const stream = conversationService.streamMessage(
      req.user.id,
      request.conversationId,
      request.message,
      request.agentId,
      request.projectId,
      { signal: abortController.signal },
    );

    for await (const event of stream) {
      if (
        res.writableEnded ||
        abortController.signal.aborted ||
        res.socket?.destroyed
      ) {
        break;
      }

      if (event.type === "conversation") {
        writeEvent(res, "conversation", {
          conversationId: event.conversationId,
        });
        if (res.flush) res.flush();
        continue;
      }

      if (event.type === "status") {
        writeEvent(res, "status", {
          status: event.status,
          label: event.label,
          toolName: event.toolName,
        });
        if (res.flush) res.flush();
        continue;
      }

      if (event.type === "sources") {
        writeEvent(res, "sources", {
          sources: event.sources,
        });
        if (res.flush) res.flush();
        continue;
      }

      if (event.type === "token") {
        console.log("[ChatDebug] AI chunk length:", event.content?.length ?? 0);
        writeEvent(res, "token", {
          content: event.content,
        });
        if (res.flush) res.flush();
        continue;
      }

      if (event.type === "usage_limit") {
        writeEvent(res, "usage_limit", {
          usage: event.usage,
        });
        if (res.flush) res.flush();
        continue;
      }

      if (event.type === "tool_call") {
        writeEvent(res, "tool_call", {
          toolName: event.toolName,
        });
        if (res.flush) res.flush();
        continue;
      }

      if (event.type === "tool_result") {
        writeEvent(res, "tool_result", {
          toolName: event.toolName,
          content: event.content,
        });
        if (res.flush) res.flush();
        continue;
      }

      if (event.type === "done") {
        console.log("[ChatDebug] AI generation completed");
        console.log("[ChatDebug] SSE complete emitted");
        writeEvent(res, "done", {});
        if (res.flush) res.flush();
      }
    }
  } catch (error) {
    if (error.name === "AbortError" || abortController.signal.aborted) {
      return;
    }

    console.log("[ChatDebug] SSE error:", error.message);

    let clientErrorMessage = error.message || "Chat request failed.";
    if (
      error?.statusCode === 530 ||
      error?.statusCode === 502 ||
      error?.statusCode === 503 ||
      error?.statusCode === 504 ||
      error?.upstreamStatus === 530 ||
      /530|524|520|cloudflare|dns|timeout|econnreset|fetch failed/i.test(
        error?.message || "",
      )
    ) {
      clientErrorMessage =
        "The AI service is temporarily unavailable. Please try again shortly.";
    }

    if (!res.writableEnded) {
      writeEvent(res, "error", {
        message: clientErrorMessage,
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

export const getConversation = asyncHandler(async (req, res) => {
  const conversation = await conversationService.getConversationById(
    req.user.id,
    req.params.conversationId,
  );

  res.status(200).json({
    success: true,
    data: conversation,
  });
});

export const getConversations = asyncHandler(async (req, res) => {
  const { projectId } = req.query;

  console.log(
    "[ChatDebug] incoming projectId for getConversations:",
    projectId,
  );

  if (!projectId || typeof projectId !== "string" || !projectId.trim()) {
    console.warn("[ChatDebug] getConversations rejected: missing projectId");
    throw new AppError("Project ID is required.", 400, "PROJECT_ID_REQUIRED");
  }

  const conversations = await conversationService.getConversations(
    req.user.id,
    projectId,
  );

  res.status(200).json({
    success: true,
    data: conversations,
  });
});

export const getLearningSignals = asyncHandler(async (req, res) => {
  const projectId = typeof req.query.projectId === "string" ? req.query.projectId.trim() : "";
  if (!projectId) throw new AppError("Project ID is required.", 400, "PROJECT_ID_REQUIRED");
  await projectMemberModule.checkProjectAccessUseCase.execute({ projectId, userId: req.user.id });
  const signals = await conversationLearningService.listPending(projectId, req.query.limit);
  res.status(200).json({ success: true, data: signals });
});

export const reviewLearningSignal = asyncHandler(async (req, res) => {
  const projectId = typeof req.body?.projectId === "string" ? req.body.projectId.trim() : "";
  if (!projectId) throw new AppError("Project ID is required.", 400, "PROJECT_ID_REQUIRED");
  await projectMemberModule.checkProjectAccessUseCase.execute({ projectId, userId: req.user.id });
  const signal = await conversationLearningService.reviewSignal({
    projectId,
    signalId: req.params.signalId,
    status: req.body?.status,
    reviewerId: req.user.id,
  });
  res.status(200).json({ success: true, data: signal });
});

export const getConversationMessages = asyncHandler(async (req, res) => {
  const messages = await conversationService.getConversationMessages(
    req.user.id,
    req.params.conversationId,
  );

  res.status(200).json({
    success: true,
    data: messages,
  });
});

export const updateConversationTitle = asyncHandler(async (req, res) => {
  const request = new UpdateConversationTitleDto(req.body).validate();

  const conversation = await conversationService.updateConversationTitle(
    req.user.id,
    req.params.conversationId,
    request.title,
  );

  res.status(200).json({
    success: true,
    data: conversation,
  });
});

export const deleteConversation = asyncHandler(async (req, res) => {
  await conversationService.deleteConversation(
    req.user.id,
    req.params.conversationId,
  );

  res.status(200).json({
    success: true,
    message: "Conversation deleted successfully.",
  });
});

export const sendAgentReply = asyncHandler(async (req, res) => {
  const { conversationId } = req.params;
  const { message, content } = req.body;

  const createdMessage = await conversationService.sendAgentReply({
    userId: req.user.id,
    conversationId,
    content: message || content,
  });

  res.status(200).json({
    success: true,
    data: createdMessage,
  });
});

export const toggleHandover = asyncHandler(async (req, res) => {
  const { conversationId } = req.params;
  const { isHandover } = req.body;

  const conversation = await conversationService.getConversation(req.user.id, conversationId);

  let validatedHandoverAgentId = null;
  if (Boolean(isHandover)) {
    const requestedAgentId = req.body?.handoverAgentId
      ? String(req.body.handoverAgentId).trim()
      : req.user.id;
    if (requestedAgentId !== req.user.id && conversation?.projectId) {
      await projectMemberModule.checkProjectAccessUseCase.execute({
        projectId: conversation.projectId,
        userId: requestedAgentId,
      });
    }
    validatedHandoverAgentId = requestedAgentId;
  }

  const updatedConversation = await conversationService.toggleHandoverMode({
    conversationId,
    isHandover: Boolean(isHandover),
    userId: req.user.id,
    sendResumeMessage: !Boolean(isHandover),
    handoverAgentId: validatedHandoverAgentId,
  });

  res.status(200).json({
    success: true,
    data: updatedConversation,
  });
});

export const completeConversation = asyncHandler(async (req, res) => {
  const { conversationId } = req.params;

  await conversationService.getConversation(req.user.id, conversationId);

  const updatedConversation = await conversationService.completeConversation({
    userId: req.user.id,
    conversationId,
  });

  res.status(200).json({
    success: true,
    data: updatedConversation,
  });
});

export const setAgentTyping = asyncHandler(async (req, res) => {
  const { conversationId } = req.params;
  const { isTyping } = req.body;

  await conversationService.getConversation(req.user.id, conversationId);

  conversationService.setAgentTyping({
    conversationId,
    isTyping: Boolean(isTyping),
  });

  res.status(200).json({
    success: true,
    data: { isTyping: Boolean(isTyping) },
  });
});

export const streamWorkspaceEvents = asyncHandler(async (req, res) => {
  const projectId = req.realtimeProjectId;
  if (!projectId) {
    return res.status(400).json({
      success: false,
      message: "Project authorization is required for the realtime stream.",
    });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-store, no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  if (res.flushHeaders) {
    res.flushHeaders();
  }

  res.write(": connected\n\n");
  console.log(
    `[WorkspaceRealtime] Client connected. projectId=${projectId}`,
  );

  // Send periodic heartbeat comment to prevent proxy/browser idle timeouts
  const heartbeatInterval = setInterval(() => {
    try {
      res.write(": keep-alive\n\n");
    } catch {
      // Connection closed
    }
  }, 15000);

  const onMessageCreated = (event) => {
    if (event?.projectId !== projectId) return;
    console.log(
      "[WorkspaceRealtime] Broadcasting project message event:",
      {
        event: "message.created",
        projectId: event.projectId,
      },
    );
    writeEvent(res, "message.created", event);
  };

  const onStatusUpdated = (event) => {
    if (event?.projectId !== projectId) return;
    console.log(
      "[WorkspaceRealtime] Broadcasting project status event:",
      {
        event: "conversation.status.updated",
        projectId: event.projectId,
      },
    );
    writeEvent(res, "conversation.status.updated", event);
  };

  const onTitleUpdated = (event) => {
    if (event?.projectId !== projectId) return;
    console.log(
      "[WorkspaceRealtime] Broadcasting project title event:",
      {
        event: "conversation.title.updated",
        projectId: event.projectId,
      },
    );
    writeEvent(res, "conversation.title.updated", event);
  };

  workspaceRealtimeEmitter.on("conversation.message.created", onMessageCreated);
  workspaceRealtimeEmitter.on("conversation.status.updated", onStatusUpdated);
  workspaceRealtimeEmitter.on("conversation.title.updated", onTitleUpdated);

  res.on("close", () => {
    clearInterval(heartbeatInterval);
    console.log(
      `[WorkspaceRealtime] Client disconnected. projectId=${projectId}`,
    );
    workspaceRealtimeEmitter.off(
      "conversation.message.created",
      onMessageCreated,
    );
    workspaceRealtimeEmitter.off(
      "conversation.status.updated",
      onStatusUpdated,
    );
    workspaceRealtimeEmitter.off(
      "conversation.title.updated",
      onTitleUpdated,
    );
  });
});
