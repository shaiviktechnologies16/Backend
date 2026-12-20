import { EntitySchema } from "typeorm";

export const WebsiteThemeOrmEntity = new EntitySchema({
  name: "WebsiteTheme",
  tableName: "website_themes",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    key: { type: "varchar", length: 120, unique: true },
    name: { type: "varchar", length: 255 },
    description: { type: "text", nullable: true },
    category: { type: "varchar", length: 80, default: "corporate" },
    industry: { type: "varchar", length: 120, default: "technology" },
    thumbnailUrl: { name: "thumbnail_url", type: "text", nullable: true },
    previewUrl: { name: "preview_url", type: "text", nullable: true },
    rendererType: { name: "renderer_type", type: "varchar", length: 30, default: "internal" },
    rendererKey: { name: "renderer_key", type: "varchar", length: 120, nullable: true },
    version: { type: "varchar", length: 40, default: "1.0.0" },
    status: { type: "varchar", length: 30, default: "ACTIVE" },
    isSystemTheme: { name: "is_system_theme", type: "boolean", default: true },
    isDefault: { name: "is_default", type: "boolean", default: false },
    manifest: { type: "jsonb", default: {} },
    designTokens: { name: "design_tokens", type: "jsonb", default: {} },
    customizationSchema: { name: "customization_schema", type: "jsonb", default: {} },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
