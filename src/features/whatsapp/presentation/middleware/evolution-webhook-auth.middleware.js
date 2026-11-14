import crypto from "node:crypto";

export function createEvolutionWebhookAuthMiddleware(webhookSecret) {
  const secret = String(webhookSecret || "");
  const expected = Buffer.from(secret, "utf8");

  return (req, res, next) => {
    if (!secret) {
      if (process.env.NODE_ENV === "production") {
        return res.status(503).json({
          success: false,
          error: {
            code: "EVOLUTION_WEBHOOK_SECRET_MISSING",
            message: "WhatsApp webhook authentication is not configured.",
          },
        });
      }
      return next();
    }

    const received = Buffer.from(
      String(req.get("x-shaivik-webhook-secret") || ""),
      "utf8",
    );
    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(expected, received)
    ) {
      return res.status(401).json({
        success: false,
        error: {
          code: "INVALID_EVOLUTION_WEBHOOK_SECRET",
          message: "Webhook authentication failed.",
        },
      });
    }
    return next();
  };
}
