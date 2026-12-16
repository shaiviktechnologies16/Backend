import { EntitySchema } from "typeorm";

export const WebsiteSectionOrmEntity = new EntitySchema({
  name: "WebsiteSection",
  tableName: "website_sections",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    pageId: { name: "page_id", type: "uuid", nullable: false },
    sectionKey: { name: "section_key", type: "varchar", length: 120, nullable: false },
    type: { type: "varchar", length: 80, nullable: false },
    content: { type: "jsonb", nullable: false, default: "{}" },
    status: { type: "varchar", length: 30, default: "DRAFT" },
    sortOrder: { name: "sort_order", type: "integer", default: 0 },
    createdBy: { name: "created_by", type: "uuid", nullable: false },
    updatedBy: { name: "updated_by", type: "uuid", nullable: true },
    publishedAt: { name: "published_at", type: "timestamp", nullable: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
