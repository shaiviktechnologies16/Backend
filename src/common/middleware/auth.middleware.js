export const authenticate = (userRepository, jwtService) => {
  return async (req, res, next) => {
    try {
      if (req.method === "OPTIONS") {
        return next();
      }

      const authorization = req.headers.authorization;

      if (!authorization) {
        return res.status(401).json({
          success: false,
          message: "Authorization header is required.",
        });
      }

      const tokenMatch = /^Bearer\s+([^\s]+)$/i.exec(authorization.trim());
      if (!tokenMatch) {
        return res.status(401).json({
          success: false,
          message: "Authorization must use a Bearer token.",
        });
      }
      const token = tokenMatch[1];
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
