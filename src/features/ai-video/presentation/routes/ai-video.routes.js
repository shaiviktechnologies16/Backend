import express from "express";
import { uploadCharacterReferenceMiddleware } from "../middleware/character-upload.middleware.js";

export const createAiVideoRoutes = ({
  videoProjectController,
  videoCharacterController,
  videoSceneController,
  aiDirectorController,
  authMiddleware,
  workspaceContextMiddleware = null,
  viewPermissionMiddleware,
  updatePermissionMiddleware,
}) => {
  const router = express.Router();

  const middlewareList = [authMiddleware];
  if (workspaceContextMiddleware) {
    if (Array.isArray(workspaceContextMiddleware)) {
      middlewareList.push(...workspaceContextMiddleware);
    } else {
      middlewareList.push(workspaceContextMiddleware);
    }
  }

  router.use(middlewareList);

  // --- Project Routes ---
  router.post("/projects", updatePermissionMiddleware, videoProjectController.create);
  router.get("/projects", viewPermissionMiddleware, videoProjectController.list);
  router.get("/projects/:projectId", viewPermissionMiddleware, videoProjectController.get);
  router.delete("/projects/:projectId", updatePermissionMiddleware, videoProjectController.delete);

  // --- Character Routes ---
  router.post(
    "/characters/reference-image",
    updatePermissionMiddleware,
    uploadCharacterReferenceMiddleware,
    videoCharacterController.uploadReferenceImage,
  );
  router.post("/characters", updatePermissionMiddleware, videoCharacterController.create);
  router.get("/characters", viewPermissionMiddleware, videoCharacterController.list);
  router.get("/characters/:characterId", viewPermissionMiddleware, videoCharacterController.get);

  // --- Scene Routes ---
  router.post("/projects/:projectId/scenes", updatePermissionMiddleware, videoSceneController.create);
  router.patch("/scenes/:sceneId", updatePermissionMiddleware, videoSceneController.update);
  router.delete("/scenes/:sceneId", updatePermissionMiddleware, videoSceneController.delete);
  router.patch("/scenes/:sceneId/status", updatePermissionMiddleware, videoSceneController.updateStatus);

  // --- Scene Video Generation Routes (Primary Animated Video Pipeline) ---
  router.post("/projects/:projectId/scenes/videos", updatePermissionMiddleware, videoSceneController.generateAllVideos);
  router.post("/projects/:projectId/scenes/:sceneNumber/video", updatePermissionMiddleware, videoSceneController.generateVideo);
  router.post("/scenes/:sceneId/video", updatePermissionMiddleware, videoSceneController.generateVideo);

  // --- Scene Image Generation Routes (Optional Preview) ---
  router.post("/projects/:projectId/scenes/images", updatePermissionMiddleware, videoSceneController.generateAllImages);
  router.post("/projects/:projectId/scenes/:sceneNumber/image", updatePermissionMiddleware, videoSceneController.generateImage);
  router.post("/scenes/:sceneId/image", updatePermissionMiddleware, videoSceneController.generateImage);

  // --- Generation Stages (Orchestration) ---
  router.post("/projects/:projectId/scenes/:sceneId/stages/:stage", updatePermissionMiddleware, videoSceneController.executeStage);
  router.post("/projects/:projectId/scenes/:sceneId/stages/:stage/retry", updatePermissionMiddleware, videoSceneController.retryStage);

  // --- AI Director Routes ---
  router.post("/projects/:projectId/script", updatePermissionMiddleware, aiDirectorController.generateScript);
  router.post("/projects/:projectId/storyboard", updatePermissionMiddleware, aiDirectorController.generateStoryboard);
  router.get("/projects/:projectId/progress", viewPermissionMiddleware, aiDirectorController.getProgress);

  return router;
};

export default createAiVideoRoutes;
