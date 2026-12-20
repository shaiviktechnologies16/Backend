import { AppError } from "../../../common/errors/AppError.js";

const DEFAULT_TITLE = { en: "Untitled page" };

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 150);
}

function localized(value, locale, fallback = "en") {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return value[locale] ?? value[fallback] ?? Object.values(value)[0] ?? "";
}

function localizeTree(value, locale, fallback = "en") {
  if (Array.isArray(value)) return value.map((item) => localizeTree(item, locale, fallback));
  if (!value || typeof value !== "object") return value;
  if (Object.prototype.hasOwnProperty.call(value, locale) || Object.prototype.hasOwnProperty.call(value, fallback)) {
    return localizeTree(localized(value, locale, fallback), locale, fallback);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, localizeTree(item, locale, fallback)]));
}

function isEmptyFieldValue(val) {
  if (val === undefined || val === null) return true;
  if (typeof val === "string") return val.trim() === "";
  if (typeof val === "object" && !Array.isArray(val)) {
    const vals = Object.values(val);
    return vals.length === 0 || vals.every((v) => isEmptyFieldValue(v));
  }
  return false;
}

function derivePrimaryLabel(mod, input, defaultLocale = "en") {
  if (input?.name && !isEmptyFieldValue(input.name)) {
    return typeof input.name === "object"
      ? String(localized(input.name, defaultLocale, defaultLocale) || "").trim()
      : String(input.name).trim();
  }
  const content = input?.content || {};
  const fields = Array.isArray(mod?.fieldDefinitions) ? mod.fieldDefinitions : [];
  const preferredKeys = ["name", "companyName", "brandName", "title", "question", "customerName", "phone", "email"];
  for (const key of preferredKeys) {
    if (!isEmptyFieldValue(content[key])) {
      const val = localized(content[key], defaultLocale, defaultLocale);
      if (typeof val === "string" && val.trim()) return val.trim().slice(0, 250);
    }
  }
  for (const field of fields) {
    if (!isEmptyFieldValue(content[field.key])) {
      const val = localized(content[field.key], defaultLocale, defaultLocale);
      if (typeof val === "string" && val.trim()) return val.trim().slice(0, 250);
    }
  }
  return mod?.name || "Entry";
}

function normalizeApiBaseUrl(rawUrl) {
  const value = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!value) return "";
  return value.replace(/\/(api\/v1|api|v1)$/i, "");
}

function buildSampleResponseFromFields(fields = [], kind = "COLLECTION", locale = "en") {
  const sampleContent = {};
  for (const field of fields) {
    if (!field?.key || ["name", "slug"].includes(field.key)) continue;
    if (field.type === "number") sampleContent[field.key] = 0;
    else if (field.type === "boolean") sampleContent[field.key] = true;
    else if (field.type === "url") sampleContent[field.key] = "https://example.com";
    else if (field.type === "email") sampleContent[field.key] = "contact@example.com";
    else if (field.type === "image") sampleContent[field.key] = "https://cdn.example.com/image.png";
    else sampleContent[field.key] = field.localized ? `Sample ${field.label || field.key} (${locale})` : `Sample ${field.label || field.key}`;
  }
  const sampleItem = {
    id: "00000000-0000-0000-0000-000000000001",
    name: `Sample item (${locale})`,
    slug: "sample-item",
    content: sampleContent,
    sortOrder: 0,
  };
  if (kind === "SINGLETON") {
    return {
      website: { name: "Website Name", slug: "website-slug", defaultLocale: locale },
      locale,
      collection: "module-slug",
      module: { name: "Module Name", slug: "module-slug", kind: "SINGLETON" },
      item: sampleItem,
    };
  }
  return {
    website: { name: "Website Name", slug: "website-slug", defaultLocale: locale },
    locale,
    collection: "module-slug",
    module: { name: "Module Name", slug: "module-slug", kind: "COLLECTION" },
    pagination: { offset: 0, limit: 50, total: 1 },
    items: [sampleItem],
  };
}

export class WebsiteCmsService {
  constructor({ dataSource, organizationFeatureAccessRepository }) {
    this.dataSource = dataSource;
    this.websiteRepository = dataSource.getRepository("Website");
    this.pageRepository = dataSource.getRepository("WebsitePage");
    this.sectionRepository = dataSource.getRepository("WebsiteSection");
    this.languageRepository = dataSource.getRepository("WebsiteLanguage");
    this.navigationRepository = dataSource.getRepository("WebsiteNavigation");
    this.seoRepository = dataSource.getRepository("WebsiteSeo");
    this.contentRepository = dataSource.getRepository("WebsiteContentEntry");
    this.templateRepository = dataSource.getRepository("WebsiteTemplate");
    this.themeRepository = dataSource.getRepository("WebsiteTheme");
    this.moduleRepository = dataSource.getRepository("WebsiteModule");
    this.companyProfileRepository = dataSource.getRepository("CompanyProfile");
    this.organizationFeatureAccessRepository = organizationFeatureAccessRepository;
  }

  async assertEnabled(organizationId) {
    const enabled = await this.organizationFeatureAccessRepository.isEnabled(
      organizationId,
      "WEBSITE_MANAGEMENT",
    );
    if (!enabled) throw new AppError("Website Management is not enabled for this organization.", 403, "WEBSITE_FEATURE_NOT_ENABLED");
  }

  async getWebsite(organizationId, idOrSlug) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idOrSlug);
    const where = isUuid ? { id: idOrSlug, organizationId } : { slug: idOrSlug, organizationId };
    const website = await this.websiteRepository.findOne({ where });
    if (!website) throw new AppError("Website not found.", 404, "WEBSITE_NOT_FOUND");
    return website;
  }

  async getPage(organizationId, websiteId, pageId) {
    const website = await this.getWebsite(organizationId, websiteId);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pageId);
    const page = await this.pageRepository.findOne({ where: { ...(isUuid ? { id: pageId } : { slug: pageId }), websiteId: website.id } });
    if (!page) throw new AppError("Website page not found.", 404, "WEBSITE_PAGE_NOT_FOUND");
    return { website, page };
  }

  async listTemplates() {
    return this.templateRepository.find({ where: { status: "ACTIVE" }, order: { name: "ASC" } });
  }

  async listThemes(websiteId, organizationId) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const [themes, active, draft] = await Promise.all([
      this.themeRepository.find({ where: { status: "ACTIVE" }, order: { name: "ASC" } }),
      website.activeThemeId ? this.themeRepository.findOne({ where: { id: website.activeThemeId } }) : null,
      website.draftThemeId ? this.themeRepository.findOne({ where: { id: website.draftThemeId } }) : null,
    ]);
    return { themes, activeTheme: active, draftTheme: draft };
  }

  async getTheme(organizationId, websiteId, themeKey) {
    await this.assertEnabled(organizationId);
    await this.getWebsite(organizationId, websiteId);
    const theme = await this.themeRepository.findOne({ where: { key: String(themeKey || ""), status: "ACTIVE" } });
    if (!theme) throw new AppError("This website theme is unavailable.", 404, "WEBSITE_THEME_NOT_FOUND");
    return theme;
  }

  async selectDraftTheme(organizationId, websiteId, themeKey) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const theme = await this.themeRepository.findOne({ where: { key: String(themeKey || ""), status: "ACTIVE" } });
    if (!theme) throw new AppError("This website theme is unavailable.", 404, "WEBSITE_THEME_NOT_FOUND");
    website.draftThemeId = theme.id;
    await this.websiteRepository.save(website);
    const activeTheme = website.activeThemeId ? await this.themeRepository.findOne({ where: { id: website.activeThemeId } }) : null;
    return { activeTheme, draftTheme: theme };
  }

  async platformListThemes() {
    return this.themeRepository.find({ order: { name: "ASC" } });
  }

  async platformUpdateTheme(themeId, input) {
    const theme = await this.themeRepository.findOne({ where: { id: themeId } });
    if (!theme) throw new AppError("Website theme not found.", 404, "WEBSITE_THEME_NOT_FOUND");
    if (theme.isDefault && input.status === "INACTIVE") throw new AppError("The default fallback theme must remain enabled.", 400, "WEBSITE_DEFAULT_THEME_REQUIRED");
    Object.assign(theme, {
      ...(input.status !== undefined ? { status: input.status === "ACTIVE" ? "ACTIVE" : "INACTIVE" } : {}),
      ...(input.category !== undefined ? { category: String(input.category).slice(0, 80) } : {}),
      ...(input.industry !== undefined ? { industry: String(input.industry).slice(0, 120) } : {}),
      ...(input.thumbnailUrl !== undefined ? { thumbnailUrl: input.thumbnailUrl || null } : {}),
      ...(input.previewUrl !== undefined ? { previewUrl: input.previewUrl || null } : {}),
    });
    return this.themeRepository.save(theme);
  }

  async resolvePublicTheme(themeId) {
    const selected = themeId ? await this.themeRepository.findOne({ where: { id: themeId, status: "ACTIVE" } }) : null;
    if (selected) return selected;
    if (themeId) console.error(`[WebsiteTheme] Invalid active theme ${themeId}; using the original coded website.`);
    return null;
  }

  async resolvePlatformOrganizationId(idOrSlug) {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idOrSlug)) {
      return idOrSlug;
    }
    const organization = await this.dataSource.getRepository("Organization").findOne({
      select: { id: true },
      where: { slug: idOrSlug },
    });
    if (!organization) throw new AppError("Organization not found.", 404, "ORGANIZATION_NOT_FOUND");
    return organization.id;
  }

  async createTemplate(userId, input) {
    const slug = slugify(input.slug || input.name);
    if (!slug || !input.name) throw new AppError("Template name is required.", 400, "WEBSITE_TEMPLATE_NAME_REQUIRED");
    const template = this.templateRepository.create({ slug, name: input.name, industry: input.industry || "Custom", description: input.description || null, defaultLocale: input.defaultLocale || "en", supportedLocales: input.supportedLocales || [input.defaultLocale || "en"], moduleDefinitions: input.moduleDefinitions || [], createdBy: userId, updatedBy: userId });
    return this.templateRepository.save(template);
  }

  async updateTemplate(userId, id, input) {
    const template = await this.templateRepository.findOne({ where: { id } });
    if (!template) throw new AppError("Website template not found.", 404, "WEBSITE_TEMPLATE_NOT_FOUND");
    Object.assign(template, { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.industry !== undefined ? { industry: input.industry } : {}), ...(input.description !== undefined ? { description: input.description } : {}), ...(input.status !== undefined ? { status: input.status } : {}), ...(input.moduleDefinitions !== undefined ? { moduleDefinitions: input.moduleDefinitions, version: template.version + 1 } : {}), updatedBy: userId });
    return this.templateRepository.save(template);
  }

  async duplicateTemplate(userId, id, name) {
    const source = await this.templateRepository.findOne({ where: { id } });
    if (!source) throw new AppError("Website template not found.", 404, "WEBSITE_TEMPLATE_NOT_FOUND");
    return this.createTemplate(userId, { name: name || `${source.name} Copy`, industry: source.industry, description: source.description, defaultLocale: source.defaultLocale, supportedLocales: source.supportedLocales, moduleDefinitions: source.moduleDefinitions });
  }

  async listModules(organizationId, websiteId, options = {}) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const where = options.includeDisabled ? { websiteId: website.id } : { websiteId: website.id, enabled: true };
    return this.moduleRepository.find({ where, order: { sortOrder: "ASC", name: "ASC" } });
  }

  async createModule(organizationId, userId, websiteId, input) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const moduleKey = slugify(input.moduleKey || input.name);
    if (!moduleKey || !input.name) throw new AppError("Module name is required.", 400, "WEBSITE_MODULE_NAME_REQUIRED");
    const existing = await this.moduleRepository.findOne({ where: { websiteId: website.id, moduleKey } });
    if (existing) throw new AppError(`Module "${moduleKey}" already exists for this website.`, 409, "WEBSITE_MODULE_EXISTS");
    const defaultFields = [
      { key: "name", label: "Name", type: "text", required: true, localized: true, order: 0 },
      { key: "slug", label: "Slug", type: "text", required: false, localized: false, order: 1 },
      { key: "shortDescription", label: "Short description", type: "multiline", required: false, localized: true, order: 2 },
      { key: "description", label: "Description", type: "rich_text", required: false, localized: true, order: 3 },
      { key: "imageUrl", label: "Image", type: "image", required: false, localized: false, order: 4 },
    ];
    const kind = input.kind === "SINGLETON" ? "SINGLETON" : "COLLECTION";
    return this.moduleRepository.save(this.moduleRepository.create({
      websiteId: website.id,
      moduleKey,
      name: input.name,
      description: input.description || null,
      kind,
      schemaVersion: 1,
      fieldDefinitions: Array.isArray(input.fields || input.fieldDefinitions) && (input.fields || input.fieldDefinitions).length
        ? (input.fields || input.fieldDefinitions)
        : defaultFields,
      settings: { ...(input.settings || {}), isCustom: true, source: "CUSTOM" },
      enabled: input.enabled !== false,
      sortOrder: input.sortOrder ?? 0,
      createdBy: userId,
      updatedBy: userId,
    }));
  }

  async updateModule(organizationId, userId, websiteId, moduleIdOrKey, input) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(moduleIdOrKey);
    const mod = await this.moduleRepository.findOne({
      where: isUuid ? { id: moduleIdOrKey, websiteId: website.id } : { moduleKey: moduleIdOrKey, websiteId: website.id },
    });
    if (!mod) throw new AppError("Website module not found.", 404, "WEBSITE_MODULE_NOT_FOUND");
    const nextModuleKey = input.moduleKey !== undefined && input.moduleKey !== mod.moduleKey ? slugify(input.moduleKey) : mod.moduleKey;
    if (nextModuleKey !== mod.moduleKey) {
      const duplicate = await this.moduleRepository.findOne({ where: { websiteId: website.id, moduleKey: nextModuleKey } });
      if (duplicate) throw new AppError(`Module "${nextModuleKey}" already exists.`, 409, "WEBSITE_MODULE_EXISTS");
    }
    const nextFields = input.fields !== undefined ? input.fields : input.fieldDefinitions;
    Object.assign(mod, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.kind !== undefined ? { kind: input.kind === "SINGLETON" ? "SINGLETON" : "COLLECTION" } : {}),
      ...(nextFields !== undefined ? { fieldDefinitions: nextFields, schemaVersion: (mod.schemaVersion || 1) + 1 } : {}),
      ...(input.settings !== undefined ? { settings: { ...(mod.settings || {}), ...input.settings } } : {}),
      ...(input.enabled !== undefined ? { enabled: Boolean(input.enabled) } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: Number(input.sortOrder) || 0 } : {}),
      moduleKey: nextModuleKey,
      updatedBy: userId,
    });
    return this.moduleRepository.save(mod);
  }

  async removeModule(organizationId, websiteId, moduleIdOrKey) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(moduleIdOrKey);
    const mod = await this.moduleRepository.findOne({
      where: isUuid ? { id: moduleIdOrKey, websiteId: website.id } : { moduleKey: moduleIdOrKey, websiteId: website.id },
    });
    if (!mod) throw new AppError("Website module not found.", 404, "WEBSITE_MODULE_NOT_FOUND");
    await this.moduleRepository.remove(mod);
    return { id: mod.id, moduleKey: mod.moduleKey };
  }

  async findTemplateByIdOrSlug(templateIdOrSlug) {
    if (!templateIdOrSlug) return null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(templateIdOrSlug);
    return this.templateRepository.findOne({
      where: isUuid ? { id: templateIdOrSlug, status: "ACTIVE" } : { slug: templateIdOrSlug, status: "ACTIVE" },
    });
  }

  async ensureWebsiteLanguages(website) {
    const existing = await this.languageRepository.find({ where: { websiteId: website.id } });
    if (existing.length > 0) return existing;
    const locales = Array.isArray(website.supportedLocales) && website.supportedLocales.length
      ? website.supportedLocales
      : [website.defaultLocale || "en"];
    return this.languageRepository.save(
      locales.map((code, index) =>
        this.languageRepository.create({
          websiteId: website.id,
          code,
          name: code.toUpperCase(),
          direction: ["ar", "he", "fa", "ur"].includes(code) ? "rtl" : "ltr",
          enabled: true,
          isDefault: code === (website.defaultLocale || locales[0]),
          sortOrder: index,
        }),
      ),
    );
  }

  mergeFieldDefinitions(existingFields = [], templateFields = []) {
    const existingList = Array.isArray(existingFields) ? [...existingFields] : [];
    const existingKeys = new Set(existingList.map((f) => f?.key).filter(Boolean));
    let added = 0;
    for (const field of Array.isArray(templateFields) ? templateFields : []) {
      if (field?.key && !existingKeys.has(field.key)) {
        existingList.push(field);
        existingKeys.add(field.key);
        added += 1;
      }
    }
    return { merged: existingList, added };
  }

  async provisionTemplate(website, templateIdOrSlug) {
    if (!templateIdOrSlug) return website;
    const template = await this.findTemplateByIdOrSlug(templateIdOrSlug);
    if (!template) throw new AppError("Website template not found.", 404, "WEBSITE_TEMPLATE_NOT_FOUND");
    website.templateId = template.id;
    website.templateVersion = template.version;
    website.supportedLocales = template.supportedLocales || [template.defaultLocale || "en"];
    website.defaultLocale = template.defaultLocale || website.defaultLocale || "en";
    const definitions = Array.isArray(template.moduleDefinitions) ? template.moduleDefinitions : [];
    for (const [index, definition] of definitions.entries()) {
      const existing = await this.moduleRepository.findOne({
        where: { websiteId: website.id, moduleKey: definition.moduleKey },
      });
      const templateFields = definition.fields || definition.fieldDefinitions || [];
      if (!existing) {
        await this.moduleRepository.save(
          this.moduleRepository.create({
            websiteId: website.id,
            moduleKey: definition.moduleKey,
            name: definition.name || definition.moduleKey,
            description: definition.description || null,
            kind: definition.kind === "SINGLETON" ? "SINGLETON" : "COLLECTION",
            schemaVersion: definition.schemaVersion || 1,
            fieldDefinitions: templateFields,
            settings: { ...(definition.settings || {}), source: "TEMPLATE" },
            enabled: definition.enabled !== false,
            sortOrder: definition.sortOrder ?? index,
          }),
        );
      } else {
        const { merged, added } = this.mergeFieldDefinitions(existing.fieldDefinitions, templateFields);
        if (added > 0) {
          existing.fieldDefinitions = merged;
          await this.moduleRepository.save(existing);
        }
      }
    }
    await this.ensureWebsiteLanguages(website);
    return website;
  }

  async reconcileTemplate(website, options = {}) {
    if (options.templateId) {
      const nextTemplate = await this.findTemplateByIdOrSlug(options.templateId);
      if (!nextTemplate) throw new AppError("Website template not found.", 404, "WEBSITE_TEMPLATE_NOT_FOUND");
      website.templateId = nextTemplate.id;
      await this.websiteRepository.save(website);
    }
    if (!website.templateId) {
      return {
        reconciled: false,
        template: null,
        addedModules: [],
        updatedModules: [],
        unexpectedModules: [],
        preservedCustomModules: [],
      };
    }
    const template = await this.templateRepository.findOne({ where: { id: website.templateId, status: "ACTIVE" } });
    if (!template) {
      return {
        reconciled: false,
        template: null,
        addedModules: [],
        updatedModules: [],
        unexpectedModules: [],
        preservedCustomModules: [],
      };
    }
    const definitions = Array.isArray(template.moduleDefinitions) ? template.moduleDefinitions : [];
    const existingModules = await this.moduleRepository.find({
      where: { websiteId: website.id },
      order: { sortOrder: "ASC", name: "ASC" },
    });
    const existingByKey = new Map(existingModules.map((mod) => [mod.moduleKey, mod]));
    const templateKeys = new Set(definitions.map((def) => def.moduleKey));

    const addedModules = [];
    const updatedModules = [];
    const kindConflicts = [];

    for (const [index, definition] of definitions.entries()) {
      const existing = existingByKey.get(definition.moduleKey);
      const templateFields = definition.fields || definition.fieldDefinitions || [];
      const targetKind = definition.kind === "SINGLETON" ? "SINGLETON" : "COLLECTION";
      if (!existing) {
        const created = await this.moduleRepository.save(
          this.moduleRepository.create({
            websiteId: website.id,
            moduleKey: definition.moduleKey,
            name: definition.name || definition.moduleKey,
            description: definition.description || null,
            kind: targetKind,
            schemaVersion: definition.schemaVersion || 1,
            fieldDefinitions: templateFields,
            settings: { ...(definition.settings || {}), source: "TEMPLATE" },
            enabled: definition.enabled !== false,
            sortOrder: definition.sortOrder ?? index,
          }),
        );
        addedModules.push(created.moduleKey);
      } else {
        let changed = false;
        const { merged, added } = this.mergeFieldDefinitions(existing.fieldDefinitions, templateFields);
        if (added > 0) {
          existing.fieldDefinitions = merged;
          changed = true;
        }
        if (existing.kind !== targetKind) {
          if (targetKind === "SINGLETON") {
            const entries = await this.contentRepository.find({ where: { websiteId: website.id, collection: existing.moduleKey } });
            if (entries.length <= 1) {
              existing.kind = "SINGLETON";
              changed = true;
              if (entries.length === 1 && !entries[0].isSingleton) {
                await this.contentRepository.update(entries[0].id, { isSingleton: true });
              }
            } else {
              kindConflicts.push({
                id: existing.id,
                moduleKey: existing.moduleKey,
                name: existing.name,
                currentKind: existing.kind,
                targetKind,
                entryCount: entries.length,
              });
            }
          } else {
            existing.kind = targetKind;
            changed = true;
          }
        }
        if (changed) {
          await this.moduleRepository.save(existing);
          updatedModules.push(existing.moduleKey);
        }
      }
    }

    const unexpectedModules = [];
    const preservedCustomModules = [];
    for (const mod of existingModules) {
      if (templateKeys.has(mod.moduleKey)) continue;
      if (mod.settings?.isCustom === true || mod.settings?.resolvedAction === "keep_as_custom") {
        preservedCustomModules.push({ id: mod.id, moduleKey: mod.moduleKey, name: mod.name, enabled: mod.enabled });
      } else {
        const entryCount = await this.contentRepository.count({ where: { websiteId: website.id, collection: mod.moduleKey } });
        unexpectedModules.push({
          id: mod.id,
          moduleKey: mod.moduleKey,
          name: mod.name,
          enabled: mod.enabled,
          entryCount,
        });
      }
    }

    if (website.templateVersion !== template.version) {
      website.templateVersion = template.version;
      await this.websiteRepository.save(website);
    }

    return {
      reconciled: true,
      template: { id: template.id, slug: template.slug, name: template.name, version: template.version },
      addedModules,
      updatedModules,
      kindConflicts,
      unexpectedModules,
      preservedCustomModules,
    };
  }

  async reconcileWebsite(organizationId, websiteId, options = {}) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    return this.reconcileTemplate(website, options);
  }

  async platformReconcileWebsite(organizationId, websiteId, options = {}) {
    const resolvedOrganizationId = await this.resolvePlatformOrganizationId(organizationId);
    const website = await this.getWebsite(resolvedOrganizationId, websiteId);
    return this.reconcileTemplate(website, options);
  }

  async resolveModule(organizationId, userId, websiteId, moduleKey, action) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const mod = await this.moduleRepository.findOne({ where: { websiteId: website.id, moduleKey } });
    if (!mod) throw new AppError("Website module not found.", 404, "WEBSITE_MODULE_NOT_FOUND");
    if (!["keep_as_custom", "keep_as_collection", "disable", "enable", "delete"].includes(action)) {
      throw new AppError("Invalid module resolution action.", 400, "WEBSITE_MODULE_ACTION_INVALID");
    }
    if (action === "delete") {
      await this.moduleRepository.remove(mod);
      return { action, moduleKey, deleted: true };
    }
    if (action === "keep_as_custom") {
      mod.enabled = true;
      mod.settings = { ...(mod.settings || {}), isCustom: true, resolvedAction: "keep_as_custom" };
    } else if (action === "keep_as_collection") {
      mod.enabled = true;
      mod.settings = { ...(mod.settings || {}), resolvedAction: "keep_as_collection" };
    } else if (action === "disable") {
      mod.enabled = false;
      mod.settings = { ...(mod.settings || {}), resolvedAction: "disable" };
    } else if (action === "enable") {
      mod.enabled = true;
      mod.settings = { ...(mod.settings || {}), resolvedAction: "enable" };
    }
    mod.updatedBy = userId;
    const saved = await this.moduleRepository.save(mod);
    return { action, moduleKey, module: saved };
  }

  async validateModuleContent(websiteId, collection, content, entryMeta = {}, defaultLocale = "en") {
    const module = await this.moduleRepository.findOne({ where: { websiteId, moduleKey: collection, enabled: true } });
    if (!module) return;
    const value = { ...(entryMeta || {}), ...(content || {}) };
    for (const field of module.fieldDefinitions || []) {
      const raw = value[field.key];
      if (field.required && isEmptyFieldValue(raw)) {
        throw new AppError(`${field.label || field.key} is required.`, 400, "WEBSITE_FIELD_REQUIRED");
      }
      if (isEmptyFieldValue(raw)) continue;
      const scalar = field.localized && typeof raw === "object" ? localized(raw, defaultLocale, defaultLocale) : raw;
      if (field.type === "number" && Number.isNaN(Number(scalar))) {
        throw new AppError(`${field.label || field.key} must be a number.`, 400, "WEBSITE_FIELD_INVALID");
      }
      if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(scalar))) {
        throw new AppError(`${field.label || field.key} is invalid.`, 400, "WEBSITE_FIELD_INVALID");
      }
      if (field.type === "url" && !/^https?:\/\/.+/i.test(String(scalar))) {
        throw new AppError(`${field.label || field.key} must be a valid http(s) URL.`, 400, "WEBSITE_FIELD_INVALID");
      }
    }
  }

  async list(organizationId) {
    await this.assertEnabled(organizationId);
    return this.websiteRepository.find({ where: { organizationId }, order: { createdAt: "DESC" } });
  }

  async platformList(organizationId) {
    const resolvedOrganizationId = await this.resolvePlatformOrganizationId(organizationId);
    return this.websiteRepository.find({ where: { organizationId: resolvedOrganizationId }, order: { createdAt: "DESC" } });
  }

  async platformListAll() {
    return this.websiteRepository.find({
      select: ["id", "organizationId", "name", "slug", "status", "templateId"],
      order: { createdAt: "DESC" },
    });
  }

  async cloneWebsiteData(sourceWebsiteId, targetWebsite, userId) {
    const sourceWebsite = await this.websiteRepository.findOne({ where: { id: sourceWebsiteId } });
    if (!sourceWebsite) throw new AppError("Source website not found.", 404, "WEBSITE_NOT_FOUND");
    if (sourceWebsite.id === targetWebsite.id) return { clonedEntries: 0, clonedModules: 0 };

    if (!targetWebsite.templateId && sourceWebsite.templateId) {
      targetWebsite.templateId = sourceWebsite.templateId;
      targetWebsite.templateVersion = sourceWebsite.templateVersion;
    }
    targetWebsite.defaultLocale = sourceWebsite.defaultLocale || targetWebsite.defaultLocale;
    targetWebsite.supportedLocales = sourceWebsite.supportedLocales || targetWebsite.supportedLocales;
    await this.websiteRepository.save(targetWebsite);

    const [sourceModules, sourceLanguages, sourceNav, sourceSeo, sourceEntries] = await Promise.all([
      this.moduleRepository.find({ where: { websiteId: sourceWebsite.id }, order: { sortOrder: "ASC" } }),
      this.languageRepository.find({ where: { websiteId: sourceWebsite.id }, order: { sortOrder: "ASC" } }),
      this.navigationRepository.find({ where: { websiteId: sourceWebsite.id }, order: { sortOrder: "ASC" } }),
      this.seoRepository.find({ where: { websiteId: sourceWebsite.id } }),
      this.contentRepository.find({ where: { websiteId: sourceWebsite.id }, order: { sortOrder: "ASC", createdAt: "ASC" } }),
    ]);

    let clonedModules = 0;
    for (const mod of sourceModules) {
      const existingMod = await this.moduleRepository.findOne({
        where: { websiteId: targetWebsite.id, moduleKey: mod.moduleKey },
      });
      if (!existingMod) {
        await this.moduleRepository.save(
          this.moduleRepository.create({
            websiteId: targetWebsite.id,
            moduleKey: mod.moduleKey,
            name: mod.name,
            description: mod.description,
            kind: mod.kind,
            schemaVersion: mod.schemaVersion,
            fieldDefinitions: mod.fieldDefinitions,
            settings: mod.settings,
            enabled: mod.enabled,
            sortOrder: mod.sortOrder,
            createdBy: userId,
            updatedBy: userId,
          }),
        );
        clonedModules += 1;
      }
    }

    const existingLangs = await this.languageRepository.find({ where: { websiteId: targetWebsite.id } });
    if (existingLangs.length === 0 && sourceLanguages.length > 0) {
      await this.languageRepository.save(
        sourceLanguages.map((lang) =>
          this.languageRepository.create({
            websiteId: targetWebsite.id,
            code: lang.code,
            name: lang.name,
            direction: lang.direction,
            enabled: lang.enabled,
            isDefault: lang.isDefault,
            sortOrder: lang.sortOrder,
          }),
        ),
      );
    }

    const existingNav = await this.navigationRepository.find({ where: { websiteId: targetWebsite.id } });
    if (existingNav.length === 0 && sourceNav.length > 0) {
      await this.navigationRepository.save(
        sourceNav.map((item) =>
          this.navigationRepository.create({
            websiteId: targetWebsite.id,
            location: item.location,
            label: item.label,
            href: item.href,
            target: item.target,
            sortOrder: item.sortOrder,
            enabled: item.enabled,
          }),
        ),
      );
    }

    for (const seo of sourceSeo) {
      if (seo.pageId) continue;
      const existingSeo = await this.seoRepository.findOne({
        where: { websiteId: targetWebsite.id, pageId: null, locale: seo.locale },
      });
      if (!existingSeo) {
        await this.seoRepository.save(
          this.seoRepository.create({
            websiteId: targetWebsite.id,
            pageId: null,
            locale: seo.locale,
            metaTitle: seo.metaTitle,
            metaDescription: seo.metaDescription,
            canonicalUrl: seo.canonicalUrl,
            ogTitle: seo.ogTitle,
            ogDescription: seo.ogDescription,
            ogImage: seo.ogImage,
            robots: seo.robots,
          }),
        );
      }
    }

    let clonedEntries = 0;
    for (const entry of sourceEntries) {
      const existingEntry = await this.contentRepository.findOne({
        where: { websiteId: targetWebsite.id, collection: entry.collection, slug: entry.slug },
      });
      if (!existingEntry) {
        await this.contentRepository.save(
          this.contentRepository.create({
            websiteId: targetWebsite.id,
            collection: entry.collection,
            name: entry.name,
            slug: entry.slug,
            content: entry.content,
            publishedName: null,
            publishedContent: null,
            publishedVisible: null,
            hasUnpublishedChanges: true,
            isSingleton: entry.isSingleton,
            status: "DRAFT",
            sortOrder: entry.sortOrder,
            visible: entry.visible,
            createdBy: userId,
            updatedBy: userId,
          }),
        );
        clonedEntries += 1;
      }
    }

    return { clonedModules, clonedEntries };
  }

  async platformCloneFrom(organizationId, userId, websiteId, sourceWebsiteId) {
    const resolvedOrganizationId = await this.resolvePlatformOrganizationId(organizationId);
    const targetWebsite = await this.getWebsite(resolvedOrganizationId, websiteId);
    const result = await this.cloneWebsiteData(sourceWebsiteId, targetWebsite, userId);
    return { website: targetWebsite, ...result };
  }

  async create(organizationId, userId, input) {
    await this.assertEnabled(organizationId);
    const slug = slugify(input.slug || input.name);
    if (!slug) throw new AppError("Website name is required.", 400, "WEBSITE_NAME_REQUIRED");
    const website = this.websiteRepository.create({
      organizationId,
      projectId: null,
      name: input.name,
      slug,
      domain: input.domain || null,
      defaultLocale: input.defaultLocale || "en",
      supportedLocales: input.supportedLocales || [input.defaultLocale || "en"],
      developerMode: input.developerMode === true,
      activeThemeId: null,
      draftThemeId: null,
      createdBy: userId,
      updatedBy: userId,
    });
    const savedWebsite = await this.websiteRepository.save(website);
    await this.provisionTemplate(savedWebsite, input.templateId);
    const persisted = await this.websiteRepository.save(savedWebsite);
    if (input.sourceWebsiteId) {
      await this.cloneWebsiteData(input.sourceWebsiteId, persisted, userId);
    }
    return persisted;
  }

  async detail(organizationId, id) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, id);
    const reconciliation = await this.reconcileTemplate(website);
    const [pages, languages, navigation, seo, modules] = await Promise.all([
      this.pageRepository.find({ where: { websiteId: website.id }, order: { sortOrder: "ASC", createdAt: "ASC" } }),
      this.languageRepository.find({ where: { websiteId: website.id }, order: { sortOrder: "ASC" } }),
      this.navigationRepository.find({ where: { websiteId: website.id }, order: { location: "ASC", sortOrder: "ASC" } }),
      this.seoRepository.find({ where: { websiteId: website.id }, order: { locale: "ASC" } }),
      this.moduleRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC", name: "ASC" } }),
    ]);
    const pageIds = pages.map((page) => page.id);
    const sections = pageIds.length
      ? await this.sectionRepository.find({ where: pageIds.map((pageId) => ({ pageId })), order: { sortOrder: "ASC", createdAt: "ASC" } })
      : [];
    return {
      ...website,
      canRevert: Boolean(website.previousPublishedSnapshot && (website.previousPublishedSnapshot.entries?.length || website.previousPublishedSnapshot.pages?.length || website.previousPublishedSnapshot.sections?.length || website.previousPublishedSnapshot.activeThemeId)),
      template: reconciliation.template,
      reconciliation,
      pages: pages.map((page) => ({
        ...page,
        sections: sections.filter((section) => section.pageId === page.id),
      })),
      languages,
      navigation,
      seo,
      modules,
    };
  }

  async overview(organizationId, id) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, id);
    const pageRows = await this.pageRepository.find({ where: { websiteId: website.id }, select: ["id", "status"] });
    const pageIds = pageRows.map((page) => page.id);
    const [modules, languages, sectionRows] = await Promise.all([
      this.moduleRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC", name: "ASC" } }),
      this.languageRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC" } }),
      pageIds.length ? this.sectionRepository.find({ where: pageIds.map((pageId) => ({ pageId, status: "DRAFT" })) }) : Promise.resolve([]),
    ]);
    const counts = await Promise.all(
      modules.map((mod) => this.contentRepository.count({ where: { websiteId: website.id, collection: mod.moduleKey } })),
    );
    const byModule = Object.fromEntries(modules.map((mod, idx) => [mod.moduleKey, counts[idx]]));
    const totalEntries = counts.reduce((sum, count) => sum + count, 0);
    return {
      website: { id: website.id, name: website.name, slug: website.slug, domain: website.domain, status: website.status, updatedAt: website.updatedAt },
      totals: { pages: pageRows.length, modules: modules.length, entries: totalEntries, byModule },
      modules: modules.map((mod, idx) => ({ id: mod.id, moduleKey: mod.moduleKey, name: mod.name, kind: mod.kind, count: counts[idx] })),
      languages,
      unpublishedChanges: sectionRows.length + pageRows.filter((page) => page.status === "DRAFT").length,
    };
  }

  async update(organizationId, userId, id, input) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, id);
    Object.assign(website, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.domain !== undefined ? { domain: input.domain || null } : {}),
      ...(input.defaultLocale !== undefined ? { defaultLocale: input.defaultLocale } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      updatedBy: userId,
    });
    return this.websiteRepository.save(website);
  }

  async remove(organizationId, id) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, id);
    await this.websiteRepository.remove(website);
    return { id: website.id };
  }

  async platformRemove(organizationId, id) {
    const resolvedOrganizationId = await this.resolvePlatformOrganizationId(organizationId);
    const website = await this.getWebsite(resolvedOrganizationId, id);
    await this.websiteRepository.remove(website);
    return { id: website.id };
  }

  async createPage(organizationId, userId, websiteId, input) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    return this.pageRepository.save(this.pageRepository.create({ websiteId: website.id, slug: input.slug, title: input.title || DEFAULT_TITLE, description: input.description || {}, sortOrder: input.sortOrder || 0, status: "DRAFT", createdBy: userId, updatedBy: userId }));
  }

  async updatePage(organizationId, userId, websiteId, pageId, input) {
    await this.assertEnabled(organizationId);
    const { page } = await this.getPage(organizationId, websiteId, pageId);
    Object.assign(page, { ...(input.slug !== undefined ? { slug: input.slug } : {}), ...(input.title !== undefined ? { title: input.title } : {}), ...(input.description !== undefined ? { description: input.description } : {}), ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}), ...(input.status !== undefined ? { status: input.status } : {}), updatedBy: userId });
    return this.pageRepository.save(page);
  }

  async removePage(organizationId, websiteId, pageId) {
    await this.assertEnabled(organizationId);
    const { page } = await this.getPage(organizationId, websiteId, pageId);
    await this.pageRepository.remove(page);
    return { id: page.id };
  }

  async resolveThemeScopeKey(website, mode = "draft") {
    const themeId = mode === "active" ? website.activeThemeId : (website.draftThemeId || website.activeThemeId);
    if (!themeId) return null;
    const theme = await this.themeRepository.findOne({ where: { id: themeId } });
    if (!theme || theme.key === "shaivik-current" || theme.key === "shaivik-original") return null;
    return theme.key;
  }

  filterEntriesForTheme(entries, themeKey) {
    const byCollection = new Map();
    for (const entry of entries) {
      if (!byCollection.has(entry.collection)) byCollection.set(entry.collection, []);
      byCollection.get(entry.collection).push(entry);
    }
    const result = [];
    for (const list of byCollection.values()) {
      const themed = themeKey ? list.filter((item) => item.themeKey === themeKey) : [];
      if (themed.length > 0) {
        result.push(...themed);
      } else {
        result.push(...list.filter((item) => !item.themeKey));
      }
    }
    return result;
  }

  async ensureThemeCollectionFork(website, collection, themeKey, userId) {
    if (!themeKey) return new Map();
    const allEntries = await this.contentRepository.find({
      where: { websiteId: website.id, collection },
      order: { sortOrder: "ASC", createdAt: "ASC" },
    });
    const existingThemed = allEntries.filter((item) => item.themeKey === themeKey);
    if (existingThemed.length > 0) return new Map();
    const baseline = allEntries.filter((item) => !item.themeKey);
    const idMap = new Map();
    for (const src of baseline) {
      const cloned = await this.contentRepository.save(this.contentRepository.create({
        websiteId: website.id,
        collection: src.collection,
        themeKey,
        name: src.name,
        slug: src.slug,
        content: src.content ? JSON.parse(JSON.stringify(src.content)) : {},
        publishedName: src.publishedName,
        publishedContent: src.publishedContent ? JSON.parse(JSON.stringify(src.publishedContent)) : null,
        publishedVisible: src.publishedVisible,
        hasUnpublishedChanges: src.hasUnpublishedChanges,
        isSingleton: src.isSingleton,
        status: src.status,
        sortOrder: src.sortOrder,
        visible: src.visible,
        createdBy: userId || src.createdBy,
        updatedBy: userId || src.updatedBy,
        publishedAt: src.publishedAt,
      }));
      idMap.set(src.id, cloned);
    }
    return idMap;
  }

  async listContent(organizationId, websiteId, collection, search = "") {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const themeKey = await this.resolveThemeScopeKey(website, "draft");
    const rawEntries = await this.contentRepository.find({
      where: { websiteId: website.id, collection },
      order: { sortOrder: "ASC", createdAt: "ASC" },
    });
    const entries = this.filterEntriesForTheme(rawEntries, themeKey);
    const normalizedSearch = String(search || "").trim().toLowerCase();
    return normalizedSearch
      ? entries.filter((entry) => `${entry.name} ${entry.slug}`.toLowerCase().includes(normalizedSearch))
      : entries;
  }

  async createContent(organizationId, userId, websiteId, collection, input) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const themeKey = await this.resolveThemeScopeKey(website, "draft");
    await this.ensureThemeCollectionFork(website, collection, themeKey, userId);
    const mod = await this.moduleRepository.findOne({ where: { websiteId: website.id, moduleKey: collection } });
    const isSingleton = mod?.kind === "SINGLETON";
    const derivedName = derivePrimaryLabel(mod, input, website.defaultLocale || "en");
    const slug = isSingleton ? collection : slugify(input.slug || derivedName || `${collection}-${Date.now()}`);
    if (!slug || !derivedName) throw new AppError("Content name is required.", 400, "WEBSITE_CONTENT_NAME_REQUIRED");
    await this.validateModuleContent(website.id, collection, input.content, { name: derivedName, slug }, website.defaultLocale || "en");

    if (isSingleton) {
      const existingCandidates = await this.contentRepository.find({ where: { websiteId: website.id, collection } });
      const existingSingleton = (themeKey
        ? existingCandidates.find((item) => item.themeKey === themeKey)
        : existingCandidates.find((item) => !item.themeKey)) || null;
      if (existingSingleton) {
        return this.updateContent(organizationId, userId, website.id, existingSingleton.id, {
          name: derivedName,
          slug,
          content: input.content || {},
          visible: input.visible,
        });
      }
    }

    return this.contentRepository.save(this.contentRepository.create({
      websiteId: website.id,
      collection,
      themeKey,
      name: derivedName,
      slug,
      content: input.content || {},
      publishedName: null,
      publishedContent: null,
      publishedVisible: null,
      hasUnpublishedChanges: true,
      isSingleton,
      status: "DRAFT",
      sortOrder: input.sortOrder || 0,
      visible: input.visible !== false,
      createdBy: userId,
      updatedBy: userId,
    }));
  }

  async updateContent(organizationId, userId, websiteId, entryId, input) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    let entry = await this.contentRepository.findOne({ where: { id: entryId, websiteId: website.id } });
    if (!entry) throw new AppError("Website content entry not found.", 404, "WEBSITE_CONTENT_NOT_FOUND");
    const themeKey = await this.resolveThemeScopeKey(website, "draft");
    if (themeKey && !entry.themeKey) {
      const forked = await this.ensureThemeCollectionFork(website, entry.collection, themeKey, userId);
      if (forked.has(entry.id)) {
        entry = forked.get(entry.id);
      }
    }
    const mod = await this.moduleRepository.findOne({ where: { websiteId: website.id, moduleKey: entry.collection } });
    const nextContent = input.content !== undefined ? input.content : entry.content;
    const nextName = input.name !== undefined
      ? derivePrimaryLabel(mod, { name: input.name, content: nextContent }, website.defaultLocale || "en")
      : (input.content !== undefined ? derivePrimaryLabel(mod, { content: nextContent }, website.defaultLocale || "en") : entry.name);
    const nextSlug = entry.isSingleton
      ? entry.collection
      : (input.slug !== undefined ? slugify(input.slug) : entry.slug);

    if (input.content !== undefined || input.name !== undefined) {
      await this.validateModuleContent(website.id, entry.collection, nextContent, {
        name: nextName,
        slug: nextSlug,
      }, website.defaultLocale || "en");
    }

    if (entry.status === "PUBLISHED" && !entry.publishedContent) {
      entry.publishedName = entry.name;
      entry.publishedContent = entry.content;
      entry.publishedVisible = entry.visible;
    }

    Object.assign(entry, {
      name: nextName,
      slug: nextSlug || entry.slug,
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.visible !== undefined ? { visible: input.visible } : {}),
      hasUnpublishedChanges: true,
      updatedBy: userId,
    });
    return this.contentRepository.save(entry);
  }

  async removeContent(organizationId, websiteId, entryId) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    let entry = await this.contentRepository.findOne({ where: { id: entryId, websiteId: website.id } });
    if (!entry) throw new AppError("Website content entry not found.", 404, "WEBSITE_CONTENT_NOT_FOUND");
    const themeKey = await this.resolveThemeScopeKey(website, "draft");
    if (themeKey && !entry.themeKey) {
      const forked = await this.ensureThemeCollectionFork(website, entry.collection, themeKey, entry.createdBy);
      if (forked.has(entry.id)) {
        entry = forked.get(entry.id);
      }
    }
    await this.contentRepository.remove(entry);
    return { id: entry.id };
  }

  async upsertSection(organizationId, userId, websiteId, pageId, input) {
    await this.assertEnabled(organizationId);
    const { page } = await this.getPage(organizationId, websiteId, pageId);
    let section = await this.sectionRepository.findOne({ where: { pageId: page.id, sectionKey: input.sectionKey } });
    section = section || this.sectionRepository.create({ pageId: page.id, sectionKey: input.sectionKey, createdBy: userId });
    Object.assign(section, { type: input.type || section.type, content: input.content || {}, sortOrder: input.sortOrder || 0, status: input.status || "DRAFT", updatedBy: userId });
    return this.sectionRepository.save(section);
  }

  async removeSection(organizationId, websiteId, pageId, sectionId) {
    await this.assertEnabled(organizationId);
    const { page } = await this.getPage(organizationId, websiteId, pageId);
    const section = await this.sectionRepository.findOne({
      where: { id: sectionId, pageId: page.id },
    });
    if (!section) {
      throw new AppError("Website section not found.", 404, "WEBSITE_SECTION_NOT_FOUND");
    }
    await this.sectionRepository.remove(section);
    return { id: section.id };
  }

  async replaceLanguages(organizationId, websiteId, languages) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    await this.languageRepository.delete({ websiteId: website.id });
    return this.languageRepository.save((languages || []).map((language, index) => this.languageRepository.create({ websiteId: website.id, code: language.code, name: language.name, direction: language.direction || "ltr", enabled: language.enabled !== false, isDefault: Boolean(language.isDefault), sortOrder: language.sortOrder ?? index })));
  }

  async replaceNavigation(organizationId, websiteId, navigation) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    await this.navigationRepository.delete({ websiteId: website.id });
    return this.navigationRepository.save((navigation || []).map((item, index) => this.navigationRepository.create({ websiteId: website.id, location: item.location || "HEADER", label: item.label || {}, href: item.href || "/", target: item.target || "_self", sortOrder: item.sortOrder ?? index, enabled: item.enabled !== false })));
  }

  async upsertSeo(organizationId, websiteId, input) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    let seo = await this.seoRepository.findOne({ where: { websiteId: website.id, pageId: input.pageId || null, locale: input.locale || website.defaultLocale } });
    seo = seo || this.seoRepository.create({ websiteId: website.id, pageId: input.pageId || null, locale: input.locale || website.defaultLocale });
    Object.assign(seo, { metaTitle: input.metaTitle || null, metaDescription: input.metaDescription || null, canonicalUrl: input.canonicalUrl || null, ogTitle: input.ogTitle || null, ogDescription: input.ogDescription || null, ogImage: input.ogImage || null, robots: input.robots || "index,follow" });
    return this.seoRepository.save(seo);
  }

  async publish(organizationId, userId, websiteId) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const draftTheme = website.draftThemeId ? await this.themeRepository.findOne({ where: { id: website.draftThemeId, status: "ACTIVE" } }) : null;
    await this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const entries = await manager.find("WebsiteContentEntry", { where: { websiteId: website.id } });
      const pagesBeforePublish = await manager.find("WebsitePage", { where: { websiteId: website.id } });
      const sectionsBeforePublish = pagesBeforePublish.length ? await manager.find("WebsiteSection", { where: pagesBeforePublish.map((page) => ({ pageId: page.id })) }) : [];
      let previousPublishedSnapshot = website.previousPublishedSnapshot || null;
      if (website.status === "PUBLISHED") {
        const previouslyPublishedEntries = entries.filter((entry) => entry.status === "PUBLISHED");
        previousPublishedSnapshot = {
            publishedAt: website.lastPublishedAt || now.toISOString(),
            entries: previouslyPublishedEntries.map((entry) => ({
              id: entry.id,
              collection: entry.collection,
              name: entry.publishedName ?? entry.name,
              slug: entry.slug,
              content: entry.publishedContent ?? entry.content,
              visible: entry.publishedVisible ?? entry.visible,
              sortOrder: entry.sortOrder,
              isSingleton: entry.isSingleton,
              createdBy: entry.createdBy,
              publishedAt: entry.publishedAt,
            })),
            pages: pagesBeforePublish.filter((page) => page.status === "PUBLISHED").map((page) => ({ id: page.id, slug: page.slug, title: page.title, description: page.description, status: page.status, sortOrder: page.sortOrder, createdBy: page.createdBy, publishedAt: page.publishedAt })),
            sections: sectionsBeforePublish.filter((section) => section.status === "PUBLISHED").map((section) => ({ id: section.id, pageId: section.pageId, sectionKey: section.sectionKey, type: section.type, content: section.content, status: section.status, sortOrder: section.sortOrder, createdBy: section.createdBy, publishedAt: section.publishedAt })),
            activeThemeId: website.activeThemeId,
          };
      }
      await manager.update("Website", website.id, {
        status: "PUBLISHED",
        lastPublishedAt: now,
        previousPublishedSnapshot,
        activeThemeId: draftTheme?.id || null,
        updatedBy: userId,
      });
      const pages = await manager.find("WebsitePage", { where: { websiteId: website.id } });
      for (const page of pages) {
        await manager.update("WebsitePage", page.id, { status: "PUBLISHED", publishedAt: now, updatedBy: userId });
        await manager.update("WebsiteSection", { pageId: page.id }, { status: "PUBLISHED", publishedAt: now, updatedBy: userId });
      }
      for (const entry of entries) {
        await manager.update("WebsiteContentEntry", entry.id, {
          publishedName: entry.name,
          publishedContent: entry.content,
          publishedVisible: entry.visible,
          hasUnpublishedChanges: false,
          status: "PUBLISHED",
          publishedAt: now,
          updatedBy: userId,
        });
      }
    });
    return this.detail(organizationId, website.id);
  }

  async revertPublish(organizationId, userId, websiteId) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    const snapshot = website.previousPublishedSnapshot;
    if (!snapshot || (!Array.isArray(snapshot.entries) && !snapshot.activeThemeId)) {
      throw new AppError("No previous published version is available to revert to.", 400, "WEBSITE_NO_PREVIOUS_PUBLISH");
    }
    const restoredTheme = snapshot.activeThemeId ? await this.themeRepository.findOne({ where: { id: snapshot.activeThemeId, status: "ACTIVE" } }) : null;
    if (snapshot.activeThemeId && !restoredTheme) throw new AppError("The previous published theme is no longer available.", 409, "WEBSITE_PREVIOUS_THEME_UNAVAILABLE");
    await this.dataSource.transaction(async (manager) => {
      const snapshotById = new Map((snapshot.entries || []).map((item) => [item.id, item]));
      const currentEntries = await manager.find("WebsiteContentEntry", { where: { websiteId: website.id } });
      for (const entry of currentEntries) {
        const prev = snapshotById.get(entry.id);
        if (prev) {
          await manager.update("WebsiteContentEntry", entry.id, {
            name: prev.name,
            content: prev.content,
            visible: prev.visible,
            sortOrder: prev.sortOrder ?? entry.sortOrder,
            publishedName: prev.name,
            publishedContent: prev.content,
            publishedVisible: prev.visible,
            hasUnpublishedChanges: false,
            status: "PUBLISHED",
            updatedBy: userId,
          });
        } else {
          await manager.update("WebsiteContentEntry", entry.id, {
            status: "DRAFT",
            publishedName: null,
            publishedContent: null,
            publishedVisible: null,
            hasUnpublishedChanges: true,
            updatedBy: userId,
          });
        }
      }
      const currentEntryIds = new Set(currentEntries.map((entry) => entry.id));
      for (const previous of snapshot.entries || []) {
        if (currentEntryIds.has(previous.id)) continue;
        await manager.save("WebsiteContentEntry", {
          id: previous.id, websiteId: website.id, collection: previous.collection,
          name: previous.name, slug: previous.slug, content: previous.content,
          publishedName: previous.name, publishedContent: previous.content,
          visible: previous.visible, publishedVisible: previous.visible,
          sortOrder: previous.sortOrder || 0, isSingleton: Boolean(previous.isSingleton),
          status: "PUBLISHED", hasUnpublishedChanges: false, createdBy: previous.createdBy || userId,
          updatedBy: userId, publishedAt: previous.publishedAt || new Date(),
        });
      }
      const snapshotPages = new Map((snapshot.pages || []).map((page) => [page.id, page]));
      const currentPages = await manager.find("WebsitePage", { where: { websiteId: website.id } });
      for (const page of currentPages) {
        const previous = snapshotPages.get(page.id);
        await manager.update("WebsitePage", page.id, previous
          ? { slug: previous.slug, title: previous.title, description: previous.description, status: previous.status, sortOrder: previous.sortOrder, updatedBy: userId }
          : { status: "DRAFT", updatedBy: userId });
      }
      const currentPageIds = new Set(currentPages.map((page) => page.id));
      for (const previous of snapshot.pages || []) {
        if (currentPageIds.has(previous.id)) continue;
        await manager.save("WebsitePage", { ...previous, websiteId: website.id, createdBy: previous.createdBy || userId, updatedBy: userId, publishedAt: previous.publishedAt || new Date() });
      }
      const snapshotSections = new Map((snapshot.sections || []).map((section) => [section.id, section]));
      const allPageIds = [...new Set([...currentPages.map((page) => page.id), ...(snapshot.pages || []).map((page) => page.id)])];
      const currentSections = allPageIds.length ? await manager.find("WebsiteSection", { where: allPageIds.map((pageId) => ({ pageId })) }) : [];
      for (const section of currentSections) {
        const previous = snapshotSections.get(section.id);
        await manager.update("WebsiteSection", section.id, previous
          ? { sectionKey: previous.sectionKey, type: previous.type, content: previous.content, status: previous.status, sortOrder: previous.sortOrder, updatedBy: userId }
          : { status: "DRAFT", updatedBy: userId });
      }
      const currentSectionIds = new Set(currentSections.map((section) => section.id));
      for (const previous of snapshot.sections || []) {
        if (currentSectionIds.has(previous.id)) continue;
        await manager.save("WebsiteSection", { ...previous, createdBy: previous.createdBy || userId, updatedBy: userId, publishedAt: previous.publishedAt || new Date() });
      }
      await manager.update("Website", website.id, {
        previousPublishedSnapshot: null,
        lastPublishedAt: snapshot.publishedAt ? new Date(snapshot.publishedAt) : website.lastPublishedAt,
        activeThemeId: restoredTheme?.id || null,
        draftThemeId: restoredTheme?.id || null,
        updatedBy: userId,
      });
    });
    return this.detail(organizationId, website.id);
  }

  async publicBootstrap(slug, locale = "en") {
    const website = await this.getPublishedWebsite(slug);
    const [pages, languages, navigation, seo, contentEntries, companyProfile, modules, activeTheme] = await Promise.all([
      this.pageRepository.find({ where: { websiteId: website.id, status: "PUBLISHED" }, order: { sortOrder: "ASC" } }),
      this.languageRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC" } }),
      this.navigationRepository.find({ where: { websiteId: website.id, enabled: true }, order: { location: "ASC", sortOrder: "ASC" } }),
      this.seoRepository.find({ where: { websiteId: website.id, locale } }),
      this.contentRepository.find({ where: { websiteId: website.id, status: "PUBLISHED", visible: true }, order: { collection: "ASC", sortOrder: "ASC" } }),
      this.companyProfileRepository.findOne({ where: { organizationId: website.organizationId } }),
      this.moduleRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC", name: "ASC" } }),
      this.resolvePublicTheme(website.activeThemeId),
    ]);
    const enabledModuleKeys = new Set(modules.map((mod) => mod.moduleKey));
    const activeThemeKey = activeTheme && activeTheme.key !== "shaivik-current" && activeTheme.key !== "shaivik-original" ? activeTheme.key : null;
    const themedEntries = this.filterEntriesForTheme(contentEntries, activeThemeKey);
    const filteredEntries = (modules.length
      ? themedEntries.filter((entry) => enabledModuleKeys.has(entry.collection))
      : themedEntries
    ).filter((entry) => (entry.publishedVisible ?? entry.visible) === true);
    const pageIds = pages.map((page) => page.id);
    const sections = pageIds.length ? await this.sectionRepository.find({ where: pageIds.map((pageId) => ({ pageId, status: "PUBLISHED" })), order: { sortOrder: "ASC" } }) : [];
    const publicTheme = activeTheme ? {
      key: activeTheme.key,
      name: activeTheme.name,
      version: activeTheme.version,
      rendererType: activeTheme.rendererType,
      rendererKey: activeTheme.rendererKey,
      previewUrl: activeTheme.previewUrl,
      manifest: activeTheme.manifest,
      designTokens: activeTheme.designTokens,
    } : { key: "shaivik-original", name: "Original website", version: "1.0.0", rendererType: "internal", rendererKey: "original-code" };
    const publicSite = { name: website.name, slug: website.slug, domain: website.domain, defaultLocale: website.defaultLocale };
    return {
      site: publicSite,
      theme: publicTheme,
      website: { ...publicSite, theme: publicTheme },
      company: companyProfile ? { companyName: companyProfile.companyName, logo: companyProfile.logo, coverImage: companyProfile.coverImage, tagline: companyProfile.tagline, description: companyProfile.description, email: companyProfile.email, phone: companyProfile.phone, street: companyProfile.street, area: companyProfile.area, city: companyProfile.city, state: companyProfile.state, country: companyProfile.country, postalCode: companyProfile.postalCode, primaryColor: companyProfile.primaryColor, secondaryColor: companyProfile.secondaryColor, accentColor: companyProfile.accentColor, socialLinks: { linkedin: companyProfile.linkedin, twitter: companyProfile.twitter, instagram: companyProfile.instagram, facebook: companyProfile.facebook, youtube: companyProfile.youtube } } : null,
      locale,
      languages,
      modules: modules.map((mod) => ({ slug: mod.moduleKey, name: mod.name, kind: mod.kind })),
      navigation: navigation.map((item) => ({ location: item.location, label: localized(item.label, locale, website.defaultLocale), href: item.href, target: item.target })),
      pages: pages.map((page) => ({ slug: page.slug, title: localized(page.title, locale, website.defaultLocale), description: localized(page.description, locale, website.defaultLocale), sections: sections.filter((section) => section.pageId === page.id).map((section) => ({ key: section.sectionKey, type: section.type, content: localizeTree(section.content, locale, website.defaultLocale), sortOrder: section.sortOrder })) })),
      collections: filteredEntries.reduce((result, entry) => {
        const pubName = entry.publishedName ?? entry.name;
        const pubContent = entry.publishedContent ?? entry.content;
        (result[entry.collection] ||= []).push({ id: entry.id, name: localized(pubName, locale, website.defaultLocale), slug: entry.slug, content: localizeTree(pubContent, locale, website.defaultLocale), sortOrder: entry.sortOrder });
        return result;
      }, {}),
      seo,
    };
  }

  async getPublishedWebsite(identifier) {
    const value = String(identifier || "").trim();
    const domain = value.replace(/^https?:\/\//i, "").replace(/\/$/, "").split("/")[0].toLowerCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
    const where = isUuid
      ? [{ id: value, status: "PUBLISHED" }]
      : [{ slug: value, status: "PUBLISHED" }, { domain, status: "PUBLISHED" }];
    const website = await this.websiteRepository.findOne({ where });
    if (!website) throw new AppError("Website not found.", 404, "WEBSITE_NOT_FOUND");
    return website;
  }

  async publicPage(slug, pageSlug, locale = "en") {
    const website = await this.getPublishedWebsite(slug);
    const page = await this.pageRepository.findOne({ where: { websiteId: website.id, slug: pageSlug, status: "PUBLISHED" } });
    if (!page) throw new AppError("Published website page not found.", 404, "WEBSITE_PAGE_NOT_FOUND");
    const [sections, seo] = await Promise.all([
      this.sectionRepository.find({ where: { pageId: page.id, status: "PUBLISHED" }, order: { sortOrder: "ASC" } }),
      this.seoRepository.findOne({ where: { websiteId: website.id, pageId: page.id, locale } }),
    ]);
    return { website: { name: website.name, slug: website.slug, defaultLocale: website.defaultLocale }, locale, page: { slug: page.slug, title: localized(page.title, locale, website.defaultLocale), description: localized(page.description, locale, website.defaultLocale), sections: sections.map((section) => ({ key: section.sectionKey, type: section.type, content: localizeTree(section.content, locale, website.defaultLocale), sortOrder: section.sortOrder })) }, seo };
  }

  async getEnabledPublicModule(websiteId, moduleSlug) {
    const mod = await this.moduleRepository.findOne({ where: { websiteId, moduleKey: moduleSlug, enabled: true } });
    if (!mod) throw new AppError(`Public module "${moduleSlug}" is not available for this website.`, 404, "WEBSITE_MODULE_NOT_FOUND");
    return mod;
  }

  async publicContentDetail(slug, collection, entrySlug, locale = "en") {
    const website = await this.getPublishedWebsite(slug);
    const mod = await this.getEnabledPublicModule(website.id, collection);
    const activeThemeKey = await this.resolveThemeScopeKey(website, "active");
    const candidates = await this.contentRepository.find({ where: { websiteId: website.id, collection, slug: entrySlug, status: "PUBLISHED" } });
    const entry = this.filterEntriesForTheme(candidates, activeThemeKey)[0];
    if (!entry || (entry.publishedVisible ?? entry.visible) !== true) throw new AppError("Published website content not found.", 404, "WEBSITE_CONTENT_NOT_FOUND");
    const pubName = entry.publishedName ?? entry.name;
    const pubContent = entry.publishedContent ?? entry.content;
    return {
      website: { name: website.name, slug: website.slug, defaultLocale: website.defaultLocale },
      locale,
      collection,
      module: { name: mod.name, slug: mod.moduleKey, kind: mod.kind },
      item: { id: entry.id, name: localized(pubName, locale, website.defaultLocale), slug: entry.slug, content: localizeTree(pubContent, locale, website.defaultLocale), sortOrder: entry.sortOrder },
    };
  }

  async publicContent(slug, collection, search = "", locale = "en", options = {}) {
    const website = await this.getPublishedWebsite(slug);
    const mod = await this.getEnabledPublicModule(website.id, collection);
    const activeThemeKey = await this.resolveThemeScopeKey(website, "active");
    const rawEntries = await this.contentRepository.find({
      where: { websiteId: website.id, collection, status: "PUBLISHED" },
      order: { sortOrder: "ASC", createdAt: "ASC" },
    });
    const entries = this.filterEntriesForTheme(rawEntries, activeThemeKey).filter((entry) => (entry.publishedVisible ?? entry.visible) === true);
    const query = String(search || "").trim().toLowerCase();
    const filters = options.filters && typeof options.filters === "object" ? options.filters : {};
    const filterEntries = Object.entries(filters).filter(([, val]) => val !== undefined && val !== null && String(val).trim() !== "");

    let filtered = entries.filter((entry) => {
      const pubName = entry.publishedName ?? entry.name;
      const pubContent = entry.publishedContent ?? entry.content;
      const locName = String(localized(pubName, locale, website.defaultLocale) || "");
      const locContent = localizeTree(pubContent, locale, website.defaultLocale) || {};
      if (query && !`${locName} ${entry.slug} ${JSON.stringify(locContent)}`.toLowerCase().includes(query)) {
        return false;
      }
      for (const [key, filterValue] of filterEntries) {
        const rawField = key === "name" ? locName : key === "slug" ? entry.slug : locContent?.[key];
        if (rawField === undefined || rawField === null) return false;
        if (typeof rawField === "boolean") {
          if (String(rawField) !== String(filterValue).toLowerCase()) return false;
        } else if (String(rawField).toLowerCase() !== String(filterValue).toLowerCase()) {
          return false;
        }
      }
      return true;
    });

    const sortField = ["sortOrder", "name", "createdAt", "updatedAt", "publishedAt"].includes(options.sort) ? options.sort : "sortOrder";
    const sortDir = String(options.order || "asc").toLowerCase() === "desc" ? -1 : 1;
    filtered = [...filtered].sort((a, b) => {
      if (sortField === "name") {
        return String(localized(a.publishedName ?? a.name, locale, website.defaultLocale)).localeCompare(String(localized(b.publishedName ?? b.name, locale, website.defaultLocale))) * sortDir;
      }
      if (sortField === "createdAt" || sortField === "updatedAt" || sortField === "publishedAt") {
        return ((new Date(a[sortField] || 0).getTime()) - (new Date(b[sortField] || 0).getTime())) * sortDir;
      }
      return ((a.sortOrder || 0) - (b.sortOrder || 0)) * sortDir;
    });

    const mapEntry = (entry) => ({
      id: entry.id,
      name: localized(entry.publishedName ?? entry.name, locale, website.defaultLocale),
      slug: entry.slug,
      content: localizeTree(entry.publishedContent ?? entry.content, locale, website.defaultLocale),
      sortOrder: entry.sortOrder,
    });

    if (mod.kind === "SINGLETON") {
      const single = filtered[0] ? mapEntry(filtered[0]) : null;
      return {
        website: { name: website.name, slug: website.slug, defaultLocale: website.defaultLocale },
        locale,
        collection,
        module: { name: mod.name, slug: mod.moduleKey, kind: mod.kind },
        item: single,
      };
    }

    const offset = Math.max(0, Number(options.offset) || 0);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 50));
    const items = filtered.slice(offset, offset + limit);
    return {
      website: { name: website.name, slug: website.slug, defaultLocale: website.defaultLocale },
      locale,
      collection,
      module: { name: mod.name, slug: mod.moduleKey, kind: mod.kind },
      pagination: { offset, limit, total: filtered.length },
      items: items.map(mapEntry),
    };
  }

  async developerDocumentation(organizationId, websiteId, options = {}) {
    await this.assertEnabled(organizationId);
    const website = await this.getWebsite(organizationId, websiteId);
    let featureDeveloperMode = Boolean(options.featureDeveloperMode);
    if (!featureDeveloperMode && !website.developerMode) {
      featureDeveloperMode = await this.organizationFeatureAccessRepository.isEnabled(
        organizationId,
        "WEBSITE_DEVELOPER_MODE",
      );
    }
    if (!website.developerMode && !featureDeveloperMode) {
      throw new AppError("Developer Mode is not enabled for this website.", 403, "WEBSITE_DEVELOPER_MODE_DISABLED");
    }
    await this.reconcileTemplate(website);
    const [modules, languages] = await Promise.all([
      this.moduleRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC", name: "ASC" } }),
      this.languageRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC" } }),
    ]);

    const origin = normalizeApiBaseUrl(
      process.env.PUBLIC_API_BASE_URL || process.env.API_BASE_URL || options.requestOrigin || "",
    );
    const basePath = `/api/v1/public/websites/${website.slug}`;
    const fullBaseUrl = origin ? `${origin}${basePath}` : basePath;
    const defaultLocale = website.defaultLocale || "en";
    const supportedLocales = Array.isArray(languages) && languages.length
      ? languages.map((lang) => lang.code)
      : (Array.isArray(website.supportedLocales) && website.supportedLocales.length ? website.supportedLocales : [defaultLocale]);
    const secondaryLocale = supportedLocales.find((code) => code !== defaultLocale) || defaultLocale;

    const moduleDocs = await Promise.all(
      modules.map(async (module) => {
        const rawPublished = await this.contentRepository.find({
          where: { websiteId: website.id, collection: module.moduleKey, status: "PUBLISHED" },
          order: { sortOrder: "ASC", createdAt: "ASC" },
        });
        const publishedEntries = rawPublished.filter((entry) => (entry.publishedVisible ?? entry.visible) === true);
        const publishedCount = publishedEntries.length;
        const hasPublishedContent = publishedCount > 0;
        const collectionPath = `${basePath}/content/${module.moduleKey}`;
        const entryPath = module.kind === "SINGLETON" ? null : `${basePath}/content/${module.moduleKey}/{entrySlug}`;
        const fullCollectionUrl = `${fullBaseUrl}/content/${module.moduleKey}`;
        const fullEntryUrl = entryPath ? `${fullBaseUrl}/content/${module.moduleKey}/{entrySlug}` : null;
        const mapPreview = (entry) => ({
          id: entry.id,
          name: localized(entry.publishedName ?? entry.name, defaultLocale, defaultLocale),
          slug: entry.slug,
          content: localizeTree(entry.publishedContent ?? entry.content, defaultLocale, defaultLocale),
          sortOrder: entry.sortOrder,
        });
        const publishedPreview = hasPublishedContent
          ? module.kind === "SINGLETON"
            ? {
                website: { name: website.name, slug: website.slug, defaultLocale },
                locale: defaultLocale,
                collection: module.moduleKey,
                module: { name: module.name, slug: module.moduleKey, kind: module.kind },
                item: mapPreview(publishedEntries[0]),
              }
            : {
                website: { name: website.name, slug: website.slug, defaultLocale },
                locale: defaultLocale,
                collection: module.moduleKey,
                module: { name: module.name, slug: module.moduleKey, kind: module.kind },
                pagination: { offset: 0, limit: 50, total: publishedCount },
                items: publishedEntries.slice(0, 2).map(mapPreview),
              }
          : null;

        const queryParameters = module.kind === "SINGLETON"
          ? [
              { name: "locale", type: "string", required: false, default: defaultLocale, description: "Target locale code for localized fields." },
            ]
          : [
              { name: "locale", type: "string", required: false, default: defaultLocale, description: "Target locale code for localized fields." },
              { name: "search", type: "string", required: false, description: "Case-insensitive search across name and content." },
              { name: "offset", type: "number", required: false, default: 0, description: "Pagination offset." },
              { name: "limit", type: "number", required: false, default: 50, description: "Max items per page (1-100)." },
              { name: "sort", type: "string", required: false, default: "sortOrder", description: "Sort field: sortOrder, name, createdAt, updatedAt, publishedAt." },
              { name: "order", type: "string", required: false, default: "asc", description: "Sort direction: asc or desc." },
            ];

        return {
          id: module.id,
          name: module.name,
          slug: module.moduleKey,
          description: module.description || `Retrieve published ${module.name.toLowerCase()} content.`,
          kind: module.kind,
          method: "GET",
          collectionPath,
          entryPath,
          fullCollectionUrl,
          fullEntryUrl,
          fields: module.fieldDefinitions || [],
          requestParams: [
            { name: "websiteSlug", in: "path", required: true, example: website.slug },
            { name: "moduleSlug", in: "path", required: true, example: module.moduleKey },
            ...(entryPath ? [{ name: "entrySlug", in: "path", required: false, example: publishedEntries[0]?.slug || "sample-entry" }] : []),
          ],
          query: queryParameters.map((q) => q.name),
          queryParameters,
          localizationExamples: supportedLocales.map((loc) => `${fullCollectionUrl}?locale=${loc}`),
          paginationInfo: module.kind === "SINGLETON" ? null : { defaultLimit: 50, maxLimit: 100, offsetParam: "offset", limitParam: "limit" },
          filteringInfo: module.kind === "SINGLETON" ? null : { searchParam: "search", sortParam: "sort", orderParam: "order", fieldFilters: (module.fieldDefinitions || []).map((f) => f.key) },
          responseSchema: buildSampleResponseFromFields(module.fieldDefinitions || [], module.kind, defaultLocale),
          publishedCount,
          hasPublishedContent,
          publishingStatus: website.status !== "PUBLISHED"
            ? "WEBSITE_DRAFT"
            : hasPublishedContent
              ? "PUBLISHED"
              : "NO_PUBLISHED_CONTENT",
          publishedPreview,
          curlExamples: {
            list: `curl -X GET "${fullCollectionUrl}?locale=${defaultLocale}${module.kind === "SINGLETON" ? "" : "&limit=50"}" -H "Accept: application/json"`,
            localized: `curl -X GET "${fullCollectionUrl}?locale=${secondaryLocale}" -H "Accept: application/json"`,
            ...(fullEntryUrl ? { detail: `curl -X GET "${fullBaseUrl}/content/${module.moduleKey}/${publishedEntries[0]?.slug || "sample-entry"}?locale=${defaultLocale}" -H "Accept: application/json"` } : {}),
          },
          status: module.enabled ? "ENABLED" : "DISABLED",
        };
      }),
    );

    const global = [
      {
        name: "Bootstrap",
        slug: "bootstrap",
        method: "GET",
        path: `${basePath}/bootstrap`,
        fullUrl: `${fullBaseUrl}/bootstrap`,
        description: "Fetch published website metadata, company profile, navigation, pages, enabled collections, and SEO in one request.",
        query: ["locale"],
        queryParameters: [{ name: "locale", type: "string", required: false, default: defaultLocale, description: "Target locale code." }],
        curlExample: `curl -X GET "${fullBaseUrl}/bootstrap?locale=${defaultLocale}" -H "Accept: application/json"`,
        responseSchema: { website: { name: website.name, slug: website.slug, defaultLocale }, locale: defaultLocale, languages: [], navigation: [], pages: [], collections: {}, seo: [] },
      },
      {
        name: "Page Content",
        slug: "pages",
        method: "GET",
        path: `${basePath}/pages/{pageSlug}`,
        fullUrl: `${fullBaseUrl}/pages/{pageSlug}`,
        description: "Fetch a published page with its sections and page-level SEO metadata.",
        query: ["locale"],
        queryParameters: [{ name: "locale", type: "string", required: false, default: defaultLocale, description: "Target locale code." }],
        curlExample: `curl -X GET "${fullBaseUrl}/pages/home?locale=${defaultLocale}" -H "Accept: application/json"`,
        responseSchema: { website: { name: website.name, slug: website.slug, defaultLocale }, locale: defaultLocale, page: { slug: "home", title: "Home", sections: [] }, seo: null },
      },
      {
        name: "Languages",
        slug: "languages",
        method: "GET",
        path: `${basePath}/languages`,
        fullUrl: `${fullBaseUrl}/languages`,
        description: "List enabled locales and the default locale configured for this website.",
        query: [],
        queryParameters: [],
        curlExample: `curl -X GET "${fullBaseUrl}/languages" -H "Accept: application/json"`,
        responseSchema: { defaultLocale, languages: [] },
      },
      {
        name: "SEO",
        slug: "seo",
        method: "GET",
        path: `${basePath}/seo`,
        fullUrl: `${fullBaseUrl}/seo`,
        description: "Fetch published SEO metadata for the website or a specific page.",
        query: ["locale", "pageSlug"],
        queryParameters: [
          { name: "locale", type: "string", required: false, default: defaultLocale, description: "Target locale code." },
          { name: "pageSlug", type: "string", required: false, description: "Optional page slug for page-specific SEO." },
        ],
        curlExample: `curl -X GET "${fullBaseUrl}/seo?locale=${defaultLocale}" -H "Accept: application/json"`,
        responseSchema: { locale: defaultLocale, seo: null },
      },
    ];

    return {
      website: {
        id: website.id,
        name: website.name,
        slug: website.slug,
        status: website.status,
        developerMode: website.developerMode,
        defaultLocale,
        supportedLocales,
      },
      publicApiBaseUrl: origin || null,
      basePath,
      fullBaseUrl,
      global,
      modules: moduleDocs,
    };
  }

  async publicLanguages(slug) {
    const website = await this.getPublishedWebsite(slug);
    return { defaultLocale: website.defaultLocale, languages: await this.languageRepository.find({ where: { websiteId: website.id, enabled: true }, order: { sortOrder: "ASC" } }) };
  }

  async publicSeo(slug, locale = "en", pageSlug = null) {
    const website = await this.getPublishedWebsite(slug);
    let pageId = null;
    if (pageSlug) {
      const page = await this.pageRepository.findOne({ where: { websiteId: website.id, slug: pageSlug, status: "PUBLISHED" } });
      pageId = page?.id || null;
    }
    return { locale, seo: await this.seoRepository.findOne({ where: { websiteId: website.id, pageId, locale } }) };
  }
}
