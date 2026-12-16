import { EntitySchema } from "typeorm";

export const WebsiteSeoOrmEntity = new EntitySchema({
  name: "WebsiteSeo",
  tableName: "website_seo",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    websiteId: { name: "website_id", type: "uuid", nullable: false },
    pageId: { name: "page_id", type: "uuid", nullable: true },
    locale: { type: "varchar", length: 20, default: "en" },
    metaTitle: { name: "meta_title", type: "varchar", length: 255, nullable: true },
    metaDescription: { name: "meta_description", type: "text", nullable: true },
    canonicalUrl: { name: "canonical_url", type: "varchar", length: 500, nullable: true },
    ogTitle: { name: "og_title", type: "varchar", length: 255, nullable: true },
    ogDescription: { name: "og_description", type: "text", nullable: true },
    ogImage: { name: "og_image", type: "text", nullable: true },
    robots: { type: "varchar", length: 100, default: "index,follow" },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
