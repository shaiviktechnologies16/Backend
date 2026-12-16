import { EntitySchema } from "typeorm";

export const WebsiteModuleOrmEntity = new EntitySchema({
  name: "WebsiteModule",
  tableName: "website_modules",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" }, websiteId: { name: "website_id", type: "uuid" }, moduleKey: { name: "module_key", type: "varchar", length: 120 }, name: { type: "varchar", length: 255 }, description: { type: "text", nullable: true }, kind: { type: "varchar", length: 30, default: "COLLECTION" }, schemaVersion: { name: "schema_version", type: "integer", default: 1 }, fieldDefinitions: { name: "field_definitions", type: "jsonb", default: [] }, settings: { type: "jsonb", default: {} }, enabled: { type: "boolean", default: true }, sortOrder: { name: "sort_order", type: "integer", default: 0 }, createdAt: { name: "created_at", type: "timestamp", createDate: true }, updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
