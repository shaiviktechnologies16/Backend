import { Router } from "express";
import { createPublicRateLimit } from "../../../../../common/middleware/public-rate-limit.middleware.js";

const twoFactorRateLimit = createPublicRateLimit({
  keyPrefix: "admin-2fa-verify",
  maxAttempts: 10,
  windowSeconds: 300,
});

export function createAdminTwoFactorRoutes({
  twoFactorService,
  authMiddleware,
  adminAuthController = null,
}) {
  const router = Router();

  if (adminAuthController?.verifyTwoFactorChallenge) {
    router.post(
      "/challenge",
      twoFactorRateLimit,
      adminAuthController.verifyTwoFactorChallenge.bind(adminAuthController),
    );
  }

  router.get("/status", authMiddleware, async (req, res, next) => {
    try {
      const data = await twoFactorService.getStatus(req.user.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post("/setup", authMiddleware, twoFactorRateLimit, async (req, res, next) => {
    try {
      const data = await twoFactorService.setup(req.user.id, req.user.email);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post("/enable", authMiddleware, twoFactorRateLimit, async (req, res, next) => {
    try {
      const data = await twoFactorService.verifyAndEnable(req.user.id, req.body?.code);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post("/disable", authMiddleware, twoFactorRateLimit, async (req, res, next) => {
    try {
      const data = await twoFactorService.disable(req.user.id, req.body?.code);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/recovery-codes/regenerate",
    authMiddleware,
    twoFactorRateLimit,
    async (req, res, next) => {
      try {
        const data = await twoFactorService.regenerateRecoveryCodes(
          req.user.id,
          req.body?.code,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
