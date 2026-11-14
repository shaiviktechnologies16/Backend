import { EventEmitter } from "events";
import { randomUUID } from "node:crypto";
import { redisClient } from "../../infrastructure/redis/redis.client.js";

const REALTIME_REDIS_CHANNEL = "workspace:realtime:v1";
const REALTIME_EVENTS = new Set([
  "conversation.message.created",
  "conversation.status.updated",
  "conversation.title.updated",
]);
const instanceId = randomUUID();

class WorkspaceRealtimeEmitter extends EventEmitter {
  emit(eventName, ...args) {
    const emitted = super.emit(eventName, ...args);

    if (
      REALTIME_EVENTS.has(eventName) &&
      args.length === 1 &&
      args[0] &&
      typeof args[0] === "object" &&
      redisClient?.isReady
    ) {
      const message = JSON.stringify({
        source: instanceId,
        eventName,
        payload: args[0],
      });
      void redisClient.publish(REALTIME_REDIS_CHANNEL, message).catch((error) => {
        console.warn("[WORKSPACE_REALTIME_PUBLISH_FAILED]", error?.message || error);
      });
    }

    return emitted;
  }

  emitFromRedis(eventName, payload) {
    return super.emit(eventName, payload);
  }
}

export const workspaceRealtimeEmitter = new WorkspaceRealtimeEmitter();
workspaceRealtimeEmitter.setMaxListeners(200);

let realtimeSubscriber = null;

export async function initializeWorkspaceRealtimePubSub(client = redisClient) {
  if (!client?.isReady) {
    return false;
  }

  if (realtimeSubscriber?.isReady) {
    return true;
  }

  const subscriber = client.duplicate();
  subscriber.on("error", (error) => {
    console.error("[WORKSPACE_REALTIME_REDIS_ERROR]", error?.message || error);
  });
  await subscriber.connect();
  await subscriber.subscribe(REALTIME_REDIS_CHANNEL, (rawMessage) => {
    try {
      const message = JSON.parse(rawMessage);
      if (
        message.source === instanceId ||
        !REALTIME_EVENTS.has(message.eventName) ||
        !message.payload ||
        typeof message.payload !== "object"
      ) {
        return;
      }

      workspaceRealtimeEmitter.emitFromRedis(
        message.eventName,
        message.payload,
      );
    } catch (error) {
      console.warn("[WORKSPACE_REALTIME_MESSAGE_INVALID]", error?.message || error);
    }
  });

  realtimeSubscriber = subscriber;
  return true;
}

export async function shutdownWorkspaceRealtimePubSub() {
  const subscriber = realtimeSubscriber;
  realtimeSubscriber = null;
  if (subscriber?.isOpen) {
    await subscriber.quit();
  }
}
