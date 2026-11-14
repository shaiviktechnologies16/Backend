import crypto from "crypto";
import { AppError } from "../errors/AppError.js";
import { connectRedis } from "../../infrastructure/redis/redis.client.js";

const incrementScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
local globalCount = 0
if KEYS[2] ~= '' then
  globalCount = redis.call('INCR', KEYS[2])
  if globalCount == 1 then redis.call('EXPIRE', KEYS[2], ARGV[2]) end
end
return { count, globalCount }
`;

export const createPublicRateLimit = ({
  keyPrefix,
  maxAttempts,
  windowSeconds,
  globalMaxAttempts = null,
}) => {
  if (!keyPrefix || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error("Public rate limit requires a key prefix and positive attempt limit.");
  }
  if (!Number.isSafeInteger(windowSeconds) || windowSeconds < 1) {
    throw new Error("Public rate limit window must be a positive integer in seconds.");
  }
  if (
    globalMaxAttempts !== null &&
    (!Number.isSafeInteger(globalMaxAttempts) || globalMaxAttempts < 1)
  ) {
    throw new Error("Public global rate limit must be a positive integer.");
  }

  const localWindows = new Map();

  return async (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const ipHash = crypto.createHash("sha256").update(ip).digest("hex");
    const ipKey = `${keyPrefix}:ip:${ipHash}`;
    const globalKey = globalMaxAttempts
      ? `${keyPrefix}:global:${new Date().toISOString().slice(0, 10)}`
      : "";

    try {
      const client = await connectRedis();
      if (client?.isOpen) {
        const result = await client.eval(incrementScript, {
          keys: [ipKey, globalKey],
          arguments: [
            String(windowSeconds),
            String(globalMaxAttempts ? windowSeconds * 2 : 0),
          ],
        });
        const [ipCount, globalCount] = result.map(Number);
        if (
          ipCount > maxAttempts ||
          (globalMaxAttempts && globalCount > globalMaxAttempts)
        ) {
          return next(
            new AppError(
              "This service has received too many requests. Please try again later.",
              429,
              "PUBLIC_RATE_LIMIT_EXCEEDED",
            ),
          );
        }
        return next();
      }

      if (process.env.NODE_ENV === "production") {
        return next(
          new AppError(
            "This service is temporarily unavailable. Please try again shortly.",
            503,
            "PUBLIC_RATE_LIMIT_UNAVAILABLE",
          ),
        );
      }

      const now = Date.now();
      let local = localWindows.get(ipKey);
      if (!local || local.expiresAt <= now) {
        local = { count: 0, expiresAt: now + windowSeconds * 1000 };
      }
      local.count += 1;
      localWindows.set(ipKey, local);
      let globalCount = 0;
      if (globalMaxAttempts) {
        let global = localWindows.get(globalKey);
        if (!global || global.expiresAt <= now) {
          global = { count: 0, expiresAt: now + windowSeconds * 1000 };
        }
        global.count += 1;
        globalCount = global.count;
        localWindows.set(globalKey, global);
      }
      if (local.count > maxAttempts || globalCount > globalMaxAttempts) {
        return next(
          new AppError(
            "This service has received too many requests. Please try again later.",
            429,
            "PUBLIC_RATE_LIMIT_EXCEEDED",
          ),
        );
      }
      if (localWindows.size > 1000) {
        for (const [key, value] of localWindows) {
          if (value.expiresAt <= now) localWindows.delete(key);
        }
      }
      return next();
    } catch (error) {
      if (process.env.NODE_ENV === "production") {
        return next(
          new AppError(
            "This service is temporarily unavailable. Please try again shortly.",
            503,
            "PUBLIC_RATE_LIMIT_UNAVAILABLE",
          ),
        );
      }
      return next();
    }
  };
};
