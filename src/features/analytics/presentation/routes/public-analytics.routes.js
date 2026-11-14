import express from "express";

export function createPublicAnalyticsRoutes({
  publicAnalyticsController,
  rateLimit,
}) {
  const router = express.Router();
  const localWindows = new Map();
  const publicRateLimiter = rateLimit || ((req, res, next) => {
    if (process.env.NODE_ENV === "production") {
      return res.status(503).json({
        success: false,
        error: "Public analytics is temporarily unavailable.",
        code: "PUBLIC_RATE_LIMIT_UNAVAILABLE",
      });
    }

    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || "unknown-ip";
    const entry = localWindows.get(ip) || { count: 0, resetAt: now + 60_000 };
    if (now >= entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + 60_000;
    }
    entry.count += 1;
    localWindows.set(ip, entry);
    if (entry.count > 120) {
      return res.status(429).json({
        success: false,
        error: "Too many tracking events. Please throttle requests.",
        code: "RATE_LIMIT_EXCEEDED",
      });
    }
    if (localWindows.size > 1000) {
      for (const [key, value] of localWindows) {
        if (now >= value.resetAt) localWindows.delete(key);
      }
    }
    return next();
  });

  // Support plain text / beacon payloads alongside json
  router.post(
    "/event",
    publicRateLimiter,
    express.text({ type: ["text/plain", "application/json", "application/x-www-form-urlencoded"] }),
    publicAnalyticsController.recordEvent,
  );

  router.post(
    "/collect",
    publicRateLimiter,
    express.text({ type: ["text/plain", "application/json", "application/x-www-form-urlencoded"] }),
    publicAnalyticsController.recordEvent,
  );

  return router;
}

