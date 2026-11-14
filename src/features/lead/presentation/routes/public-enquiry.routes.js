import { Router } from "express";

export const createPublicEnquiryRoutes = ({ publicEnquiryController, rateLimit }) => {
  const router = Router();

  router.post("/", rateLimit, publicEnquiryController.create);

  return router;
};
