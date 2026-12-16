import { EntitySchema } from "typeorm";

export const WebsiteLanguageOrmEntity = new EntitySchema({
  name: "WebsiteLanguage",
  tableName: "website_languages",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    websiteId: { name: "website_id", type: "uuid", nullable: false },
    code: { type: "varchar", length: 20, nullable: false },
    name: { type: "varchar", length: 80, nullable: false },
    direction: { type: "varchar", length: 3, default: "ltr" },
    enabled: { type: "boolean", default: true },
    isDefault: { name: "is_default", type: "boolean", default: false },
    sortOrder: { name: "sort_order", type: "integer", default: 0 },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
