import { AppError } from "../../../../common/errors/AppError.js";

/**
 * Authenticates external/client payment API calls using Shaivik application credentials
 * (X-Shaivik-Key / X-Shaivik-Secret or Authorization: Bearer <key>:<secret>).
 */
export function createPaymentApiAuthMiddleware({ shaivikPaymentsService }) {
  return async (req, _res, next) => {
    try {
      let apiKey = req.headers["x-shaivik-key"] || req.headers["x-api-key"] || "";
      let apiSecret = req.headers["x-shaivik-secret"] || req.headers["x-api-secret"] || "";

      const authHeader = String(req.headers.authorization || "");
      if ((!apiKey || !apiSecret) && authHeader.startsWith("Bearer ")) {
        const token = authHeader.slice(7).trim();
        const sep = token.indexOf(":");
        if (sep > 0) {
          apiKey = token.slice(0, sep);
          apiSecret = token.slice(sep + 1);
        }
      }

      if (!apiKey || !apiSecret) {
        throw new AppError(
          "Provide X-Shaivik-Key and X-Shaivik-Secret headers.",
          401,
          "INVALID_API_CREDENTIALS",
        );
      }

      const app = await shaivikPaymentsService.authenticateApplication(
        String(apiKey),
        String(apiSecret),
        req.headers.origin || null,
        { clientIp: req.ip || req.socket?.remoteAddress || null },
      );

      req.paymentApp = app;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
