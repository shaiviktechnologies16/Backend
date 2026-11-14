import { Router } from "express";

export const createPublicProjectRequestRoutes = ({
  publicProjectRequestController,
  rateLimit,
}) => {
  const router = Router();

  router.post("/", rateLimit, publicProjectRequestController.submit);

  return router;
};

