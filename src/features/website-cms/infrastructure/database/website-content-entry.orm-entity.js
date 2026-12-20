import { EntitySchema } from "typeorm";

export const WebsiteContentEntryOrmEntity = new EntitySchema({
  name: "WebsiteContentEntry",
  tableName: "website_content_entries",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    websiteId: { name: "website_id", type: "uuid", nullable: false },
    collection: { type: "varchar", length: 50, nullable: false },
    themeKey: { name: "theme_key", type: "varchar", length: 120, nullable: true },
    name: { type: "varchar", length: 255, nullable: false },
    slug: { type: "varchar", length: 180, nullable: false },
    content: { type: "jsonb", nullable: false, default: "{}" },
    publishedName: { name: "published_name", type: "varchar", length: 255, nullable: true },
    publishedContent: { name: "published_content", type: "jsonb", nullable: true },
    publishedVisible: { name: "published_visible", type: "boolean", nullable: true },
    hasUnpublishedChanges: { name: "has_unpublished_changes", type: "boolean", default: false },
    isSingleton: { name: "is_singleton", type: "boolean", default: false },
    status: { type: "varchar", length: 30, default: "DRAFT" },
    sortOrder: { name: "sort_order", type: "integer", default: 0 },
    visible: { type: "boolean", default: true },
    createdBy: { name: "created_by", type: "uuid", nullable: false },
    updatedBy: { name: "updated_by", type: "uuid", nullable: true },
    publishedAt: { name: "published_at", type: "timestamp", nullable: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
