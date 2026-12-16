import { UserContextEntity } from "../../domain/entities/user-context.entity.js";
import {
  ACCESS_TOKEN_COOKIE,
  getCookie,
} from "../../../../../common/security/auth-cookie.js";

export const authenticateMiddleware = ({ jwtService, userRepository }) => {
  return async (req, res, next) => {
    const authorization = req.headers.authorization;
    const cookieToken = getCookie(req, ACCESS_TOKEN_COOKIE);
    const tokenMatch = authorization
      ? /^Bearer\s+([^\s]+)$/i.exec(authorization.trim())
      : null;
    const token = cookieToken || tokenMatch?.[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!cookieToken && authorization && !tokenMatch) {
      return res.status(401).json({
        success: false,
        message: "Authorization must use a Bearer token.",
      });
    }

    try {
      const payload = jwtService.verifyAccessToken(token);
      const user = await userRepository.findById(payload.userId);

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "User not found.",
        });
      }

      if (!user.isActive) {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_DISABLED",
          message: "Account disabled.",
        });
      }

      req.context = {
        user: new UserContextEntity({
          id: user.id,
          email: user.email,
          platformRole: user.platformRole,
          permissions: payload.permissions ?? [],
        }),
        organization: null,
        project: null,
        agent: null,
      };

      req.user = req.context.user;

      return next();
    } catch (error) {
      if (
        error?.name === "JsonWebTokenError" ||
        error?.name === "TokenExpiredError" ||
        error?.name === "NotBeforeError"
      ) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired token.",
        });
      }

      return next(error);
    }
  };
};
