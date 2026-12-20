import { asyncHandler } from "../../../common/utils/asyncHandler.js";

export class WebsiteCmsController {
  constructor({ service, uploadFileUseCase }) {
    this.service = service;
    this.uploadFileUseCase = uploadFileUseCase;
  }

  list = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.list(req.context.organization.id) }));
  create = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await this.service.create(req.context.organization.id, req.context.user?.id, req.body) }));
  platformCreate = asyncHandler(async (req, res) => {
    const organizationId = await this.service.resolvePlatformOrganizationId(req.params.organizationId);
    res.status(201).json({ success: true, data: await this.service.create(organizationId, req.user?.id, req.body) });
  });
  platformList = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.platformList(req.params.organizationId) }));
  platformListAll = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.platformListAll() }));
  platformCloneFrom = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.platformCloneFrom(req.params.organizationId, req.user?.id, req.params.websiteId, req.body?.sourceWebsiteId) }));
  platformRemove = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.platformRemove(req.params.organizationId, req.params.websiteId) }));
  platformReconcile = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.platformReconcileWebsite(req.params.organizationId, req.params.websiteId, req.body || {}) }));
  platformTemplates = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.listTemplates() }));
  platformThemes = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.platformListThemes() }));
  platformUpdateTheme = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.platformUpdateTheme(req.params.themeId, req.body || {}) }));
  platformCreateTemplate = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await this.service.createTemplate(req.user?.id, req.body) }));
  platformUpdateTemplate = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.updateTemplate(req.user?.id, req.params.templateId, req.body) }));
  platformDuplicateTemplate = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await this.service.duplicateTemplate(req.user?.id, req.params.templateId, req.body.name) }));
  uploadMedia = asyncHandler(async (req, res) => {
    await this.service.getWebsite(req.context.organization.id, req.params.websiteId);
    const upload = await this.uploadFileUseCase.execute({ userId: req.context.user.id, purpose: "WEBSITE_MEDIA", organizationId: req.context.organization.id, file: req.file, metadata: req.body.metadata ? JSON.parse(req.body.metadata) : null });
    res.status(201).json({ success: true, data: upload });
  });
  detail = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.detail(req.context.organization.id, req.params.websiteId) }));
  themes = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.listThemes(req.params.websiteId, req.context.organization.id) }));
  getTheme = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.getTheme(req.context.organization.id, req.params.websiteId, req.params.themeKey) }));
  selectTheme = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.selectDraftTheme(req.context.organization.id, req.params.websiteId, req.body?.themeKey) }));
  preview = asyncHandler(async (req, res) => {
    const website = await this.service.getWebsite(req.context.organization.id, req.params.websiteId);
    const detail = await this.service.detail(req.context.organization.id, website.id);
    const [company, rawEntries, draftTheme] = await Promise.all([
      this.service.companyProfileRepository.findOne({ where: { organizationId: website.organizationId } }),
      this.service.contentRepository.find({ where: { websiteId: website.id }, order: { collection: "ASC", sortOrder: "ASC" } }),
      website.draftThemeId ? this.service.themeRepository.findOne({ where: { id: website.draftThemeId } }) : null,
    ]);
    const previewThemeKey = req.query.themeKey ? String(req.query.themeKey) : (draftTheme?.key || null);
    const scopedThemeKey = previewThemeKey && previewThemeKey !== "shaivik-current" && previewThemeKey !== "shaivik-original" ? previewThemeKey : null;
    const entries = this.service.filterEntriesForTheme(rawEntries, scopedThemeKey);
    const collections = entries.filter((entry) => entry.visible).reduce((result, entry) => {
      (result[entry.collection] ||= []).push({ id: entry.id, name: entry.name, slug: entry.slug, content: entry.content, sortOrder: entry.sortOrder });
      return result;
    }, {});
    res.set("Cache-Control", "private, no-store");
    res.json({ success: true, data: { website: { id: website.id, name: website.name, slug: website.slug, defaultLocale: website.defaultLocale }, company, activeTheme: website.activeThemeId ? await this.service.themeRepository.findOne({ where: { id: website.activeThemeId } }) : null, draftTheme, pages: detail.pages, modules: detail.modules, navigation: detail.navigation, seo: detail.seo, collections } });
  });
  overview = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.overview(req.context.organization.id, req.params.websiteId) }));
  modules = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.listModules(req.context.organization.id, req.params.websiteId, { includeDisabled: req.query.includeDisabled === "true" }) }));
  createModule = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await this.service.createModule(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.body) }));
  updateModule = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.updateModule(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.params.moduleId, req.body) }));
  removeModule = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.removeModule(req.context.organization.id, req.params.websiteId, req.params.moduleId) }));
  reconcile = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.reconcileWebsite(req.context.organization.id, req.params.websiteId, req.body || {}) }));
  resolveModule = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.resolveModule(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.params.moduleKey, req.body?.action) }));
  developerDocumentation = asyncHandler(async (req, res) => {
    const requestOrigin = req.get("host") ? `${req.protocol}://${req.get("host")}` : "";
    res.json({ success: true, data: await this.service.developerDocumentation(req.context.organization.id, req.params.websiteId, { requestOrigin }) });
  });
  update = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.update(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.body) }));
  remove = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.remove(req.context.organization.id, req.params.websiteId) }));
  createPage = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await this.service.createPage(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.body) }));
  updatePage = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.updatePage(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.params.pageId, req.body) }));
  removePage = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.removePage(req.context.organization.id, req.params.websiteId, req.params.pageId) }));
  listContent = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.listContent(req.context.organization.id, req.params.websiteId, req.params.collection, req.query.search) }));
  createContent = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await this.service.createContent(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.params.collection, req.body) }));
  updateContent = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.updateContent(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.params.entryId, req.body) }));
  removeContent = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.removeContent(req.context.organization.id, req.params.websiteId, req.params.entryId) }));
  upsertSection = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.upsertSection(req.context.organization.id, req.context.user?.id, req.params.websiteId, req.params.pageId, req.body) }));
  removeSection = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.removeSection(req.context.organization.id, req.params.websiteId, req.params.pageId, req.params.sectionId) }));
  replaceLanguages = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.replaceLanguages(req.context.organization.id, req.params.websiteId, req.body.languages) }));
  replaceNavigation = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.replaceNavigation(req.context.organization.id, req.params.websiteId, req.body.navigation) }));
  upsertSeo = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.upsertSeo(req.context.organization.id, req.params.websiteId, req.body) }));
  publish = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.publish(req.context.organization.id, req.context.user?.id, req.params.websiteId) }));
  revertPublish = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.revertPublish(req.context.organization.id, req.context.user?.id, req.params.websiteId) }));
  publicBootstrap = asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-cache, must-revalidate");
    res.json({ success: true, data: await this.service.publicBootstrap(req.params.slug, req.query.locale || "en") });
  });
  publicPage = asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-cache, must-revalidate");
    res.json({ success: true, data: await this.service.publicPage(req.params.slug, req.params.pageSlug, req.query.locale || "en") });
  });
  publicContentDetail = asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-cache, must-revalidate");
    res.json({ success: true, data: await this.service.publicContentDetail(req.params.slug, req.params.collection, req.params.entrySlug, req.query.locale || "en") });
  });
  publicContent = asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-cache, must-revalidate");
    const reserved = new Set(["search", "locale", "offset", "limit", "sort", "order"]);
    const filters = Object.fromEntries(
      Object.entries(req.query || {}).filter(([key]) => !reserved.has(key)),
    );
    res.json({
      success: true,
      data: await this.service.publicContent(
        req.params.slug,
        req.params.collection,
        req.query.search,
        req.query.locale || "en",
        { offset: req.query.offset, limit: req.query.limit, sort: req.query.sort, order: req.query.order, filters },
      ),
    });
  });
  publicLanguages = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.publicLanguages(req.params.slug) }));
  publicSeo = asyncHandler(async (req, res) => res.json({ success: true, data: await this.service.publicSeo(req.params.slug, req.query.locale || "en", req.query.pageSlug || null) }));
}
