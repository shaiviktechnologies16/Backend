import { EntitySchema } from "typeorm";

export const WebsiteNavigationOrmEntity = new EntitySchema({
  name: "WebsiteNavigation",
  tableName: "website_navigation",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    websiteId: { name: "website_id", type: "uuid", nullable: false },
    location: { type: "varchar", length: 20, nullable: false },
    label: { type: "jsonb", nullable: false, default: "{}" },
    href: { type: "varchar", length: 500, nullable: false },
    target: { type: "varchar", length: 20, default: "_self" },
    sortOrder: { name: "sort_order", type: "integer", default: 0 },
    enabled: { type: "boolean", default: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
