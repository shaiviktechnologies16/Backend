import envConfig from "../../config/env.config.js";
import {
  ACCESS_TOKEN_COOKIE,
  getCookie,
  REFRESH_TOKEN_COOKIE,
  TWO_FACTOR_CHALLENGE_COOKIE,
} from "../security/auth-cookie.js";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const EXEMPT_PATH_PREFIXES = [
  "/api/v1/payment-webhooks",
  "/api/v1/payments/webhook",
  "/api/v1/whatsapp-connections/webhook/evolution",
  "/api/public/",
  "/api/v1/public/",
];

function getAllowedOrigins() {
  const productionDefaults = [
    "https://admin.shaiviktechnologies.in",
    "https://shaiviktechnologies.in",
    "https://www.shaiviktechnologies.in",
  ];
  const devDefaults = [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:3001",
    ...productionDefaults,
  ];
  const configured = envConfig.frontend?.corsAllowedOrigins || [];
  const defaults =
    process.env.NODE_ENV === "production" ? productionDefaults : devDefaults;
  return new Set(
    (configured.length > 0 ? configured : defaults)
      .map((o) => {
        try {
          return new URL(String(o).trim()).origin.toLowerCase();
        } catch {
          return "";
        }
      })
      .filter(Boolean),
  );
}

function hasAnyAuthCookie(req) {
  return Boolean(
    getCookie(req, ACCESS_TOKEN_COOKIE) ||
      getCookie(req, REFRESH_TOKEN_COOKIE) ||
      getCookie(req, TWO_FACTOR_CHALLENGE_COOKIE),
  );
}

function isMachineApiKeyRequest(req) {
  const hasApiKeyHeaders = Boolean(
    (req.headers["x-shaivik-key"] || req.headers["x-api-key"]) &&
      (req.headers["x-shaivik-secret"] || req.headers["x-api-secret"]),
  );
  const authHeader = String(req.headers.authorization || "");
  const isBearerKeyPair = authHeader.startsWith("Bearer ") && authHeader.includes(":");
  return hasApiKeyHeaders || isBearerKeyPair;
}

export function createCsrfOriginMiddleware({
  allowedOrigins = null,
  requireOriginOnCookies = process.env.NODE_ENV === "production" ||
    process.env.CSRF_ENFORCE_ORIGIN === "true",
} = {}) {
  return (req, res, next) => {
    if (!STATE_CHANGING_METHODS.has(String(req.method || "").toUpperCase())) {
      return next();
    }

    const reqPath = req.originalUrl || req.path || req.url || "";
    if (EXEMPT_PATH_PREFIXES.some((prefix) => reqPath.startsWith(prefix))) {
      return next();
    }

    // Machine-to-machine API-key requests without auth cookies are not browser CSRF vectors
    if (isMachineApiKeyRequest(req) && !hasAnyAuthCookie(req)) {
      return next();
    }

    // Non-cookie bearer-only clients are not subject to browser cookie CSRF
    const hasCookie = hasAnyAuthCookie(req);
    const hasBearer = /^Bearer\s+[^\s]+$/i.test(String(req.headers.authorization || "").trim());
    if (!hasCookie && hasBearer) {
      return next();
    }

    const rawOrigin = req.headers?.origin || req.get?.("origin") || "";
    const origins = allowedOrigins ? new Set(allowedOrigins) : getAllowedOrigins();

    if (rawOrigin) {
      let normalized = "";
      try {
        normalized = new URL(String(rawOrigin).trim()).origin.toLowerCase();
      } catch {
        normalized = "";
      }
      if (!normalized || !origins.has(normalized)) {
        return res.status(403).json({
          success: false,
          error: {
            code: "CSRF_ORIGIN_DENIED",
            message: "Cross-origin state-changing request denied.",
          },
        });
      }
      return next();
    }

    if (hasCookie && requireOriginOnCookies) {
      return res.status(403).json({
        success: false,
        error: {
          code: "CSRF_ORIGIN_REQUIRED",
          message: "Origin header is required for cookie-authenticated mutations.",
        },
      });
    }

    return next();
  };
}
