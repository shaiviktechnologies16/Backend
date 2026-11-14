import { Router } from "express";
import { getCaptcha, login, register } from "../controller/auth.controller.js";
import { createAuthenticationRateLimiter } from "../../../common/middleware/rate-limit.middleware.js";

export function createAuthRoutes({ captchaMiddleware } = {}) {
  const router = Router();
  const registrationRateLimiter = createAuthenticationRateLimiter({
    keyPrefix: "auth:register:rate_limit",
    maximumAttemptsAllowed: 10,
  });
  const loginRateLimiter = createAuthenticationRateLimiter({
    keyPrefix: "auth:login:rate_limit",
  });
  const captchaRateLimiter = createAuthenticationRateLimiter({
    keyPrefix: "auth:captcha:rate_limit",
    maximumAttemptsAllowed: 10,
  });

  router.get("/captcha", captchaRateLimiter, getCaptcha);
  router.post("/register", registrationRateLimiter, register);

  if (captchaMiddleware) {
    router.post("/login", loginRateLimiter, captchaMiddleware, login);
  } else {
    router.post("/login", loginRateLimiter, login);
  }

  return router;
}

export default createAuthRoutes();
