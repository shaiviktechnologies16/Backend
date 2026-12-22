import crypto from "crypto";
import { connectRedis } from "../../infrastructure/redis/redis.client.js";
import { AppError } from "../errors/AppError.js";
import { envConfig } from "../../config/index.js";
import {
  logSecurityAuditEvent,
  SecurityEventTypes,
  SecuritySeverityLevels,
} from "../utils/security-audit-logger.util.js";

const getClientIpAddress = (request) => {
  return request.ip || request.socket?.remoteAddress || "unknown_ip";
};

// Keep authentication limits isolated per account as well as per IP. A shared
// office/VPN/proxy IP must not lock every account when one account fails login.
const getAuthenticationIdentity = (request, clientIpAddress) => {
  const accountIdentifier =
    request.body?.email || request.body?.username || request.body?.userEmail;

  const normalizedAccountIdentifier = accountIdentifier
    ? String(accountIdentifier).trim().toLowerCase().slice(0, 254)
    : "anonymous";

  return `${clientIpAddress}|${normalizedAccountIdentifier}`;
};

const isLoopbackIpAddress = (ipAddress) => {
  return (
    ipAddress === "127.0.0.1" ||
    ipAddress === "::1" ||
    ipAddress === "::ffff:127.0.0.1" ||
    ipAddress === "localhost" ||
    ipAddress === "unknown_ip"
  );
};

export const createAuthenticationRateLimiter = (customOptions = {}) => {
  const maximumAttemptsAllowed =
    customOptions.maximumAttemptsAllowed ||
    envConfig.security?.authRateLimitMaxAttempts ||
    5;

  const windowDurationInMinutes =
    customOptions.windowDurationInMinutes ||
    envConfig.security?.authRateLimitWindowMinutes ||
    15;

  const windowDurationInSeconds = windowDurationInMinutes * 60;
  const keyPrefix =
    String(customOptions.keyPrefix || "auth:rate_limit")
      .replace(/[^a-zA-Z0-9:_-]/g, "_")
      .slice(0, 100) || "auth:rate_limit";

  return async (request, response, next) => {
    try {
      const clientIpAddress = getClientIpAddress(request);
      const isRateLimitDisabled =
        process.env.DISABLE_AUTH_RATE_LIMIT === "true";
      // Loopback is not a safe trust boundary when the app is containerized,
      // proxied, or exposed through a tunnel. Require an explicit opt-in for
      // the local developer bypass instead of enabling it from an unset NODE_ENV.
      const allowLoopbackBypass =
        process.env.ALLOW_LOOPBACK_AUTH_RATE_LIMIT_BYPASS === "true";
      const isForceEnforced =
        request.headers["x-enforce-rate-limit"] === "true";

      // Bypass rate limiting for local development loopback unless explicitly force-enforced
      if (
        (allowLoopbackBypass || isRateLimitDisabled) &&
        isLoopbackIpAddress(clientIpAddress) &&
        !isForceEnforced
      ) {
        return next();
      }

      let redisClient;
      try {
        redisClient = await connectRedis();
      } catch (redisErr) {
        if (process.env.NODE_ENV === "production") {
          throw new AppError(
            "Authentication is temporarily unavailable. Please try again shortly.",
            503,
            "AUTH_RATE_LIMIT_UNAVAILABLE",
          );
        }
        console.warn(
          "[REDIS AUTH RATE LIMIT FAIL OPEN]",
          redisErr?.message || redisErr,
        );
        return next();
      }

      if (!redisClient || !redisClient.isOpen) {
        if (process.env.NODE_ENV === "production") {
          throw new AppError(
            "Authentication is temporarily unavailable. Please try again shortly.",
            503,
            "AUTH_RATE_LIMIT_UNAVAILABLE",
          );
        }
        console.warn("[REDIS AUTH RATE LIMIT FAIL OPEN] Client is not ready");
        return next();
      }

      const rateLimitIdentity = getAuthenticationIdentity(
        request,
        clientIpAddress,
      );
      const clientIpHash = crypto
        .createHash("sha256")
        .update(rateLimitIdentity)
        .digest("hex");
      const redisRateLimitKey = `${keyPrefix}:${clientIpHash}`;

      const currentAttemptCount = await redisClient.incr(redisRateLimitKey);

      if (currentAttemptCount === 1) {
        await redisClient.expire(redisRateLimitKey, windowDurationInSeconds);
      }

      if (currentAttemptCount > maximumAttemptsAllowed) {
        logSecurityAuditEvent({
          eventTypeString: SecurityEventTypes.AUTH_RATE_LIMIT_EXCEEDED,
          severityLevelString: SecuritySeverityLevels.HIGH,
          clientIpAddressString: clientIpAddress,
          requestEndpointString: request.originalUrl || request.path,
          incidentDetailsObject: {
            currentAttemptCount,
            maximumAttemptsAllowed,
            windowDurationInMinutes,
          },
        });

        throw new AppError(
          `Too many failed login attempts. Please try again after ${windowDurationInMinutes} minutes.`,
          429,
          "TOO_MANY_LOGIN_ATTEMPTS",
        );
      }

      // A successful authentication should not consume the failure budget.
      // Failed responses remain counted until the configured window expires.
      response.once("finish", () => {
        if (response.statusCode >= 200 && response.statusCode < 400) {
          redisClient.del(redisRateLimitKey).catch((error) => {
            console.warn(
              "[AUTH RATE LIMIT CLEAR FAIL]",
              error?.message || error,
            );
          });
        }
      });

      next();
    } catch (error) {
      if (error instanceof AppError) {
        return next(error);
      }
      if (process.env.NODE_ENV === "production") {
        return next(
          new AppError(
            "Authentication is temporarily unavailable. Please try again shortly.",
            503,
            "AUTH_RATE_LIMIT_UNAVAILABLE",
          ),
        );
      }
      console.warn(
        `[REDIS AUTH RATE LIMIT FAIL OPEN] ${error?.message || error}. Failing open for authentication request.`,
      );
      next();
    }
  };
};

export const clearAuthenticationRateLimit = async (
  clientIpAddress,
  keyPrefix = "auth:rate_limit",
  accountIdentifier = "anonymous",
) => {
  try {
    const redisClient = await connectRedis();
    const normalizedAccountIdentifier = accountIdentifier
      ? String(accountIdentifier).trim().toLowerCase().slice(0, 254)
      : "anonymous";
    const rateLimitIdentity = `${clientIpAddress}|${normalizedAccountIdentifier}`;
    const clientIpHash = crypto
      .createHash("sha256")
      .update(rateLimitIdentity)
      .digest("hex");
    const safeKeyPrefix = String(keyPrefix)
      .replace(/[^a-zA-Z0-9:_-]/g, "_")
      .slice(0, 100);
    const redisRateLimitKey = `${safeKeyPrefix}:${clientIpHash}`;
    await redisClient.del(redisRateLimitKey);

    // Also remove keys created by the previous IP-only implementation so a
    // deployment does not leave an account locked until the old key expires.
    if (normalizedAccountIdentifier === "anonymous") {
      const legacyIpHash = crypto
        .createHash("sha256")
        .update(clientIpAddress)
        .digest("hex");
      await redisClient.del(`${safeKeyPrefix}:${legacyIpHash}`);
    }
  } catch (error) {
    console.error("Failed to clear rate limit key:", error);
  }
};
