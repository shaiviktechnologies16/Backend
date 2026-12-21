import { ACCESS_TOKEN_COOKIE, getCookie } from "../security/auth-cookie.js";

export const authenticate = (userRepository, jwtService) => {
  return async (req, res, next) => {
    try {
      if (req.method === "OPTIONS") {
        return next();
      }

      const authorization = req.headers.authorization;
      const cookieToken = getCookie(req, ACCESS_TOKEN_COOKIE);
      const tokenMatch = authorization
        ? /^Bearer\s+([^\s]+)$/i.exec(authorization.trim())
        : null;
      // Prefer the HttpOnly cookie. This prevents an expired legacy bearer
      // token from overriding a valid cookie during the migration.
      const token = cookieToken || tokenMatch?.[1];

      if (!token) {
        return res.status(401).json({
          success: false,
          message: "Authentication is required.",
        });
      }

      if (!cookieToken && authorization && !tokenMatch) {
        return res.status(401).json({
          success: false,
          message: "Authorization must use a Bearer token.",
        });
      }
      const payload = jwtService.verifyAccessToken(token);
      const user = await userRepository.findById(payload.userId);

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "User not found",
        });
      }

      if (!user.isActive) {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_DISABLED",
          message: "Account disabled",
        });
      }

      req.user = {
        id: user.id,
        email: user.email,
        platformRole: user.platformRole,
        iat: payload.iat ?? null,
        authTime: payload.authTime ?? payload.auth_time ?? payload.iat ?? null,
      };

      next();
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({
          success: false,
          code: error.code,
          message: error.message,
        });
      }

      if (
        error.name === "JsonWebTokenError" ||
        error.name === "TokenExpiredError" ||
        error.name === "NotBeforeError"
      ) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired token.",
        });
      }

      console.error("[AUTHENTICATION_LOOKUP_FAILED]", error?.message || error);
      return res.status(503).json({
        success: false,
        code: "AUTHENTICATION_UNAVAILABLE",
        message: "Authentication is temporarily unavailable.",
      });
    }
  };
};
