import { EntitySchema } from "typeorm";

export const WebsitePageOrmEntity = new EntitySchema({
  name: "WebsitePage",
  tableName: "website_pages",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    websiteId: { name: "website_id", type: "uuid", nullable: false },
    slug: { type: "varchar", length: 160, nullable: false },
    title: { type: "jsonb", nullable: false, default: "{}" },
    description: { type: "jsonb", nullable: true, default: "{}" },
    status: { type: "varchar", length: 30, default: "DRAFT" },
    sortOrder: { name: "sort_order", type: "integer", default: 0 },
    createdBy: { name: "created_by", type: "uuid", nullable: false },
    updatedBy: { name: "updated_by", type: "uuid", nullable: true },
    publishedAt: { name: "published_at", type: "timestamp", nullable: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
