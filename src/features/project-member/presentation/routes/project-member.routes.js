import { Router } from "express";
import { requirePermission } from "../../../admin/presentation/middleware/require-permission.middleware.js";

export default function createProjectMemberRoutes(
  controller,
  authMiddleware,
  permissionDependencies,
) {
  const router = Router();
  router.use(authMiddleware);
  const viewPermission = requirePermission({
    ...permissionDependencies,
    permission: "members.view",
  });
  const managePermission = requirePermission({
    ...permissionDependencies,
    permission: "members.manage",
  });

  router.post(
    "/projects/:projectId/members",
    managePermission,
    controller.add,
  );
  router.get(
    "/projects/:projectId/members",
    viewPermission,
    controller.getAll,
  );
  router.patch(
    "/projects/:projectId/members/:memberId",
    managePermission,
    controller.updateRole,
  );
  router.put(
    "/projects/:projectId/members/:memberId/restore",
    managePermission,
    controller.restore,
  );
  router.delete(
    "/projects/:projectId/members/:memberId",
    managePermission,
    controller.remove,
  );
  return router;
}
