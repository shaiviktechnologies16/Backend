import { EntitySchema } from "typeorm";

export const WebsiteTemplateOrmEntity = new EntitySchema({
  name: "WebsiteTemplate",
  tableName: "website_templates",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" }, slug: { type: "varchar", length: 120, unique: true }, name: { type: "varchar", length: 255 }, industry: { type: "varchar", length: 120 }, description: { type: "text", nullable: true }, version: { type: "integer", default: 1 }, status: { type: "varchar", length: 30, default: "ACTIVE" }, defaultLocale: { name: "default_locale", type: "varchar", length: 20, default: "en" }, supportedLocales: { name: "supported_locales", type: "jsonb", default: ["en"] }, moduleDefinitions: { name: "module_definitions", type: "jsonb", default: [] }, createdBy: { name: "created_by", type: "uuid", nullable: true }, updatedBy: { name: "updated_by", type: "uuid", nullable: true }, createdAt: { name: "created_at", type: "timestamp", createDate: true }, updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
