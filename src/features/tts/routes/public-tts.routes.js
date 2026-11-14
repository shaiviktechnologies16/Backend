import express, { Router } from "express";
import { AppError } from "../../../common/errors/AppError.js";
import { sanitizeRequestBodyMiddleware } from "../../../common/middleware/sanitize-input.middleware.js";

export function createPublicTTSRoutes({ publicTtsController, generationRateLimit }) {
  const router = Router();
  const enforceGenerationRateLimit =
    generationRateLimit ||
    ((req, res, next) => {
      if (process.env.NODE_ENV === "production") {
        return next(
          new AppError(
            "Public TTS is temporarily unavailable.",
            503,
            "PUBLIC_TTS_RATE_LIMIT_UNAVAILABLE",
          ),
        );
      }
      return next();
    });

  // Route-specific body parser for public TTS:
  // Allows up to 15 MB audio file encoded as Base64 (~20 MB) plus JSON envelope (~25 MB total limit)
  const publicTtsBodyLimit =
    process.env.PUBLIC_TTS_MAX_BODY_SIZE ||
    process.env.TTS_MAX_BODY_SIZE ||
    "25mb";

  const parsePublicTtsBody = [
    express.json({ limit: publicTtsBodyLimit }),
    express.urlencoded({ limit: publicTtsBodyLimit, extended: true }),
    sanitizeRequestBodyMiddleware,
  ];

  // Status and quota information
  router.get("/status", publicTtsController.getStatus);

  // Public speech synthesis
  router.post(
    "/generate",
    enforceGenerationRateLimit,
    ...parsePublicTtsBody,
    publicTtsController.synthesize,
  );
  router.post(
    "/",
    enforceGenerationRateLimit,
    ...parsePublicTtsBody,
    publicTtsController.synthesize,
  );

  // Convert body parser overflow into a consistent public response.
  router.use((err, req, res, next) => {
    if (
      err.type === "entity.too.large" ||
      err.name === "PayloadTooLargeError" ||
      err.status === 413 ||
      err.statusCode === 413
    ) {
      return res.status(413).json({
        success: false,
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message:
            "Request entity too large. The reference audio upload exceeds the maximum allowed limit of 15 MB.",
        },
      });
    }
    return next(err);
  });

  return router;
}

