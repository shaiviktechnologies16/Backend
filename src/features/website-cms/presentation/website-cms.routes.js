import { Router } from "express";
import { requirePermission } from "../../admin/presentation/middleware/require-permission.middleware.js";
import { uploadSingleFile } from "../../upload/presentation/middleware/upload.middleware.js";
import { AppError } from "../../../common/errors/AppError.js";

export function createWebsiteCmsRoutes({ controller, workspaceMiddleware, permissions }) {
  const router = Router();
  router.use(...workspaceMiddleware);
  const permission = (name) => requirePermission({ ...permissions, permission: name });
  const workspaceAdminOnly = (req, res, next) => {
    const role = req.context?.membership?.role;
    if (req.user?.platformRole === "PLATFORM_ADMIN" || req.user?.platformRole === "PLATFORM_MANAGER" || role === "OWNER" || role === "ADMIN") return next();
    return next(new AppError("Only workspace administrators can manage website pages.", 403, "WORKSPACE_ADMIN_REQUIRED"));
  };
  router.get("/", permission("website.view"), controller.list);
  router.post("/", permission("website.create"), controller.create);
  router.get("/:websiteId", permission("website.view"), controller.detail);
  router.get("/:websiteId/themes", permission("website.view"), controller.themes);
  router.get("/:websiteId/themes/:themeKey", permission("website.view"), controller.getTheme);
  router.put("/:websiteId/theme", workspaceAdminOnly, permission("website.update"), controller.selectTheme);
  router.get("/:websiteId/preview", workspaceAdminOnly, permission("website.view"), controller.preview);
  router.get("/:websiteId/overview", permission("website.view"), controller.overview);
  router.get("/:websiteId/modules", permission("website.view"), controller.modules);
  router.post("/:websiteId/modules", workspaceAdminOnly, permission("website.create"), controller.createModule);
  router.patch("/:websiteId/modules/:moduleId", workspaceAdminOnly, permission("website.update"), controller.updateModule);
  router.delete("/:websiteId/modules/:moduleId", workspaceAdminOnly, permission("website.delete"), controller.removeModule);
  router.post("/:websiteId/modules/:moduleKey/resolve", workspaceAdminOnly, permission("website.update"), controller.resolveModule);
  router.post("/:websiteId/reconcile", workspaceAdminOnly, permission("website.update"), controller.reconcile);
  router.get("/:websiteId/developer-documentation", workspaceAdminOnly, permission("website.view"), controller.developerDocumentation);
  router.patch("/:websiteId", permission("website.update"), controller.update);
  router.delete("/:websiteId", permission("website.delete"), controller.remove);
  router.post("/:websiteId/pages", workspaceAdminOnly, permission("website.create"), controller.createPage);
  router.delete("/:websiteId/pages/:pageId", workspaceAdminOnly, permission("website.delete"), controller.removePage);
  router.post("/:websiteId/media", permission("website.media"), uploadSingleFile, controller.uploadMedia);
  router.patch("/:websiteId/pages/:pageId", permission("website.update"), controller.updatePage);
  router.get("/:websiteId/content/:collection", permission("website.view"), controller.listContent);
  router.post("/:websiteId/content/:collection", workspaceAdminOnly, permission("website.create"), controller.createContent);
  router.patch("/:websiteId/content/:collection/:entryId", workspaceAdminOnly, permission("website.update"), controller.updateContent);
  router.delete("/:websiteId/content/:collection/:entryId", workspaceAdminOnly, permission("website.delete"), controller.removeContent);
  router.put("/:websiteId/pages/:pageId/sections", permission("website.update"), controller.upsertSection);
  router.delete("/:websiteId/pages/:pageId/sections/:sectionId", workspaceAdminOnly, permission("website.delete"), controller.removeSection);
  router.put("/:websiteId/languages", permission("website.localization"), controller.replaceLanguages);
  router.put("/:websiteId/navigation", permission("website.settings"), controller.replaceNavigation);
  router.put("/:websiteId/seo", permission("website.seo"), controller.upsertSeo);
  router.post("/:websiteId/publish", permission("website.publish"), controller.publish);
  router.post("/:websiteId/revert-publish", workspaceAdminOnly, permission("website.publish"), controller.revertPublish);
  return router;
}

export function createPublicWebsiteRoutes({ controller }) {
  const router = Router();
  router.get("/:slug/bootstrap", controller.publicBootstrap);
  router.get("/:slug/pages/:pageSlug", controller.publicPage);
  router.get("/:slug/content/:collection", controller.publicContent);
  router.get("/:slug/content/:collection/:entrySlug", controller.publicContentDetail);
  router.get("/:slug/services/:entrySlug", (req, res, next) => { req.params.collection = "services"; next(); }, controller.publicContentDetail);
  router.get("/:slug/solutions/:entrySlug", (req, res, next) => { req.params.collection = "solutions"; next(); }, controller.publicContentDetail);
  router.get("/:slug/projects/:entrySlug", (req, res, next) => { req.params.collection = "portfolio"; next(); }, controller.publicContentDetail);
  router.get("/:slug/collections/:collection/:entrySlug", controller.publicContentDetail);
  router.get("/:slug/languages", controller.publicLanguages);
  router.get("/:slug/seo", controller.publicSeo);
  return router;
}

export function createPublicSiteRoutes({ controller }) {
  const router = Router();
  router.get("/:siteIdentifier", (req, res, next) => {
    req.params.slug = req.params.siteIdentifier;
    next();
  }, controller.publicBootstrap);
  return router;
}

export function createPlatformWebsiteRoutes({ controller, middleware }) {
  const router = Router();
  router.get("/themes", ...middleware, controller.platformThemes);
  router.patch("/themes/:themeId", ...middleware, controller.platformUpdateTheme);
  router.get("/templates", ...middleware, controller.platformTemplates);
  router.post("/templates", ...middleware, controller.platformCreateTemplate);
  router.patch("/templates/:templateId", ...middleware, controller.platformUpdateTemplate);
  router.post("/templates/:templateId/duplicate", ...middleware, controller.platformDuplicateTemplate);
  router.get("/", ...middleware, controller.platformListAll);
  router.get("/organizations/:organizationId", ...middleware, controller.platformList);
  router.post("/organizations/:organizationId", ...middleware, controller.platformCreate);
  router.post("/organizations/:organizationId/websites/:websiteId/clone-from", ...middleware, controller.platformCloneFrom);
  router.post("/organizations/:organizationId/websites/:websiteId/reconcile", ...middleware, controller.platformReconcile);
  router.delete("/organizations/:organizationId/websites/:websiteId", ...middleware, controller.platformRemove);
  return router;
}
