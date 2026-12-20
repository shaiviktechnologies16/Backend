import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { WebsiteCmsService } from "./application/website-cms.service.js";

const classic = { id: "theme-classic", key: "shaivik-current", name: "Shaivik Classic", version: "1.0.0", status: "ACTIVE", isDefault: true };
const studio = { id: "theme-studio", key: "shaivik-studio-v2", name: "Shaivik Studio", version: "2.0.0", status: "ACTIVE", isDefault: false };

function makeService({ orgId = "org-a", themeRows = [classic, studio], website = {} } = {}) {
  const site = { id: "00000000-0000-4000-8000-000000000001", organizationId: orgId, slug: "shaivik", status: "PUBLISHED", activeThemeId: classic.id, draftThemeId: classic.id, ...website };
  const repos = {
    Website: { findOne: async ({ where }) => where.id === site.id && where.organizationId === site.organizationId ? site : null, save: async (value) => value },
    WebsiteTheme: { find: async ({ where }) => themeRows.filter((item) => !where?.status || item.status === where.status), findOne: async ({ where }) => themeRows.find((item) => (where.id ? item.id === where.id : item.key === where.key) && (!where.status || item.status === where.status)) || null },
    WebsitePage: { find: async () => [] }, WebsiteSection: { find: async () => [] }, WebsiteLanguage: { find: async () => [] }, WebsiteNavigation: { find: async () => [] }, WebsiteSeo: { find: async () => [] }, WebsiteContentEntry: { find: async () => [] }, CompanyProfile: { findOne: async () => null }, WebsiteModule: { find: async () => [] }, WebsiteTemplate: { find: async () => [] },
  };
  const service = Object.create(WebsiteCmsService.prototype);
  service.dataSource = { getRepository: (name) => repos[name] };
  service.websiteRepository = repos.Website;
  service.themeRepository = repos.WebsiteTheme;
  service.pageRepository = repos.WebsitePage;
  service.sectionRepository = repos.WebsiteSection;
  service.languageRepository = repos.WebsiteLanguage;
  service.navigationRepository = repos.WebsiteNavigation;
  service.seoRepository = repos.WebsiteSeo;
  service.contentRepository = repos.WebsiteContentEntry;
  service.moduleRepository = repos.WebsiteModule;
  service.templateRepository = repos.WebsiteTemplate;
  service.companyProfileRepository = repos.CompanyProfile;
  service.assertEnabled = async () => true;
  service.site = site;
  service.repos = repos;
  return service;
}

test("theme seed migration registers exactly the two Shaivik themes", async () => {
  const migration = await readFile(new URL("../../database/migrations/1730003800000-create-website-theme-registry.js", import.meta.url), "utf8");
  assert.match(migration, /shaivik-current/);
  assert.match(migration, /shaivik-studio-v2/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS active_theme_id/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS draft_theme_id/);
});

test("theme list returns active themes and active/draft assignments", async () => {
  const service = makeService();
  const result = await service.listThemes("00000000-0000-4000-8000-000000000001", "org-a");
  assert.deepEqual(result.themes.map((item) => item.key), ["shaivik-current", "shaivik-studio-v2"]);
  assert.equal(result.activeTheme.key, "shaivik-current");
  assert.equal(result.draftTheme.key, "shaivik-current");
});

test("inactive themes are excluded from workspace choices", async () => {
  const service = makeService({ themeRows: [classic, { ...studio, status: "INACTIVE" }] });
  assert.deepEqual((await service.listThemes("00000000-0000-4000-8000-000000000001", "org-a")).themes.map((item) => item.key), ["shaivik-current"]);
});

test("theme detail returns an active theme for an authorized website", async () => {
  const service = makeService();
  assert.equal((await service.getTheme("org-a", "00000000-0000-4000-8000-000000000001", "shaivik-studio-v2")).version, "2.0.0");
});

test("theme detail does not expose unavailable themes", async () => {
  const service = makeService({ themeRows: [classic, { ...studio, status: "INACTIVE" }] });
  await assert.rejects(() => service.getTheme("org-a", "00000000-0000-4000-8000-000000000001", "shaivik-studio-v2"), (error) => error.errorCode === "WEBSITE_THEME_NOT_FOUND");
});

test("selecting a theme changes only the website draft", async () => {
  const service = makeService();
  const result = await service.selectDraftTheme("org-a", "00000000-0000-4000-8000-000000000001", "shaivik-studio-v2");
  assert.equal(service.site.activeThemeId, classic.id);
  assert.equal(service.site.draftThemeId, studio.id);
  assert.equal(result.activeTheme.key, "shaivik-current");
  assert.equal(result.draftTheme.key, "shaivik-studio-v2");
});

test("selecting an unknown theme is rejected", async () => {
  const service = makeService();
  await assert.rejects(() => service.selectDraftTheme("org-a", "00000000-0000-4000-8000-000000000001", "missing"), (error) => error.errorCode === "WEBSITE_THEME_NOT_FOUND");
});

test("selection cannot access another organization website", async () => {
  const service = makeService();
  await assert.rejects(() => service.selectDraftTheme("org-b", "00000000-0000-4000-8000-000000000001", "shaivik-studio-v2"), (error) => error.errorCode === "WEBSITE_NOT_FOUND");
});

test("listing cannot access another organization website", async () => {
  const service = makeService();
  await assert.rejects(() => service.listThemes("00000000-0000-4000-8000-000000000001", "org-b"), (error) => error.errorCode === "WEBSITE_NOT_FOUND");
});

test("publish promotes draft theme and records the previous theme", async () => {
  const service = makeService({ website: { draftThemeId: studio.id } });
  const updates = [];
  service.dataSource.transaction = async (callback) => callback({
    find: async (entity) => entity === "WebsiteContentEntry" ? [] : [],
    update: async (entity, id, value) => { updates.push({ entity, id, value }); Object.assign(service.site, entity === "Website" ? value : {}); },
  });
  service.detail = async () => service.site;
  await service.publish("org-a", "user-a", "00000000-0000-4000-8000-000000000001");
  assert.equal(service.site.activeThemeId, studio.id);
  const siteUpdate = updates.find((item) => item.entity === "Website").value;
  assert.equal(siteUpdate.previousPublishedSnapshot.activeThemeId, classic.id);
});

test("publish rejects a disabled selected draft theme", async () => {
  const service = makeService({ themeRows: [classic, { ...studio, status: "INACTIVE" }], website: { draftThemeId: studio.id } });
  await assert.rejects(() => service.publish("org-a", "user-a", "00000000-0000-4000-8000-000000000001"), (error) => error.errorCode === "WEBSITE_DRAFT_THEME_INVALID");
});

test("rollback restores previous theme and selected draft", async () => {
  const service = makeService({ website: { activeThemeId: studio.id, draftThemeId: studio.id, previousPublishedSnapshot: { publishedAt: new Date().toISOString(), entries: [], activeThemeId: classic.id } } });
  const updates = [];
  service.dataSource.transaction = async (callback) => callback({ find: async () => [], update: async (entity, id, value) => { updates.push({ entity, id, value }); Object.assign(service.site, entity === "Website" ? value : {}); } });
  service.detail = async () => service.site;
  await service.revertPublish("org-a", "user-a", "00000000-0000-4000-8000-000000000001");
  const siteUpdate = updates.find((item) => item.entity === "Website").value;
  assert.equal(siteUpdate.activeThemeId, classic.id);
  assert.equal(siteUpdate.draftThemeId, classic.id);
});

test("rollback rejects a previous theme that is no longer available", async () => {
  const service = makeService({ themeRows: [studio], website: { previousPublishedSnapshot: { entries: [], activeThemeId: "missing" } } });
  await assert.rejects(() => service.revertPublish("org-a", "user-a", "00000000-0000-4000-8000-000000000001"), (error) => error.errorCode === "WEBSITE_PREVIOUS_THEME_UNAVAILABLE");
});

test("rollback recreates a previously published page and section that were removed", async () => {
  const page = { id: "page-old", slug: "home", title: { en: "Home" }, status: "PUBLISHED" };
  const section = { id: "section-old", pageId: page.id, sectionKey: "hero", type: "hero", content: { title: "Original" }, status: "PUBLISHED" };
  const service = makeService({ website: { previousPublishedSnapshot: { entries: [], activeThemeId: classic.id, pages: [{ ...page, createdBy: "user-old" }], sections: [{ ...section, createdBy: "user-old" }] } } });
  const recreated = [];
  service.dataSource.transaction = async (callback) => callback({
    find: async (entity) => entity === "WebsitePage" ? [] : [],
    update: async () => {},
    save: async (entity, value) => recreated.push({ entity, value }),
  });
  service.detail = async () => service.site;
  await service.revertPublish("org-a", "user-a", "00000000-0000-4000-8000-000000000001");
  assert.ok(recreated.some(({ entity, value }) => entity === "WebsitePage" && value.id === page.id));
  assert.ok(recreated.some(({ entity, value }) => entity === "WebsiteSection" && value.id === section.id));
});

test("public bootstrap returns active theme rather than draft theme", async () => {
  const service = makeService({ website: { activeThemeId: classic.id, draftThemeId: studio.id } });
  service.websiteRepository.findOne = async () => service.site;
  service.resolvePublicTheme = async (id) => id === classic.id ? classic : studio;
  const result = await service.publicBootstrap("shaivik");
  assert.equal(result.website.theme.key, "shaivik-current");
  assert.equal(result.theme.key, "shaivik-current");
  assert.equal(result.site.slug, "shaivik");
});

test("invalid active theme safely resolves to Classic", async () => {
  const service = makeService();
  const result = await service.resolvePublicTheme("invalid-theme-id");
  assert.equal(result.key, "shaivik-current");
});

test("Classic previews the live site and Studio resolves to the internal renderer", async () => {
  const renderer = await readFile(new URL("../../../../Admin/src/features/website-cms/presentation/components/website-theme-renderer.tsx", import.meta.url), "utf8");
  const preview = await readFile(new URL("../../../../Admin/src/app/website-preview/[websiteId]/page.tsx", import.meta.url), "utf8");
  assert.match(renderer, /'shaivik-studio-v2': StudioTheme/);
  assert.match(preview, /https:\/\/www\.shaiviktechnologies\.in\//);
  assert.match(preview, /rendererType/);
  assert.match(preview, /1440/);
  assert.match(preview, /768/);
  assert.match(preview, /390/);
});
