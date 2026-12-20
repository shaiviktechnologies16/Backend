import express from "express";
import { uploadSingleFile } from "../middleware/upload.middleware.js";

export default function createPlatformStorageRoutes({
  controller,
  middleware,
}) {
  const router = express.Router();
  router.get("/overview", ...middleware, controller.overview);
  router.get("/files", ...middleware, controller.listFiles);
  router.post("/files", ...middleware, uploadSingleFile, controller.uploadFile);
  router.get("/files/:id", ...middleware, controller.detail);
  router.get("/files/:id/download", ...middleware, controller.download);
  router.delete("/files/:id", ...middleware, controller.deleteFile);
  router.get(
    "/images",
    ...middleware,
    (req, res, next) => {
      req.query.kind = "images";
      next();
    },
    controller.listFiles,
  );
  router.get("/settings", ...middleware, controller.settings);
  router.get("/backups", ...middleware, controller.backups);
  return router;
}
