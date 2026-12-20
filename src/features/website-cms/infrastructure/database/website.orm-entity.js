import { EntitySchema } from "typeorm";

export const WebsiteOrmEntity = new EntitySchema({
  name: "Website",
  tableName: "websites",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    organizationId: { name: "organization_id", type: "uuid", nullable: false },
    projectId: { name: "project_id", type: "uuid", nullable: true },
    templateId: { name: "template_id", type: "uuid", nullable: true },
    templateVersion: { name: "template_version", type: "integer", default: 1 },
    activeThemeId: { name: "active_theme_id", type: "uuid", nullable: true },
    draftThemeId: { name: "draft_theme_id", type: "uuid", nullable: true },
    name: { type: "varchar", length: 255, nullable: false },
    slug: { type: "varchar", length: 160, nullable: false, unique: true },
    domain: { type: "varchar", length: 255, nullable: true, unique: true },
    defaultLocale: { name: "default_locale", type: "varchar", length: 20, default: "en" },
    supportedLocales: { name: "supported_locales", type: "jsonb", default: ["en"] },
    developerMode: { name: "developer_mode", type: "boolean", default: false },
    previousPublishedSnapshot: { name: "previous_published_snapshot", type: "jsonb", nullable: true },
    lastPublishedAt: { name: "last_published_at", type: "timestamp", nullable: true },
    status: { type: "varchar", length: 30, default: "ACTIVE" },
    createdBy: { name: "created_by", type: "uuid", nullable: false },
    updatedBy: { name: "updated_by", type: "uuid", nullable: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
