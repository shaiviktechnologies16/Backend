import { v4 as uuid } from "uuid";

export class CreateWebsiteCms1730002700000 {
  name = "CreateWebsiteCms1730002700000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS websites (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        project_id uuid NULL, name varchar(255) NOT NULL,
        slug varchar(160) NOT NULL UNIQUE, domain varchar(255) UNIQUE, default_locale varchar(20) NOT NULL DEFAULT 'en',
        status varchar(30) NOT NULL DEFAULT 'ACTIVE', created_by uuid NOT NULL, updated_by uuid,
        created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS IDX_WEBSITES_ORGANIZATION ON websites(organization_id);
      CREATE TABLE IF NOT EXISTS website_pages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), website_id uuid NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
        slug varchar(160) NOT NULL, title jsonb NOT NULL DEFAULT '{}', description jsonb NOT NULL DEFAULT '{}',
        status varchar(30) NOT NULL DEFAULT 'DRAFT', sort_order integer NOT NULL DEFAULT 0, created_by uuid NOT NULL, updated_by uuid,
        published_at timestamp, created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW(),
        UNIQUE(website_id, slug)
      );
      CREATE INDEX IF NOT EXISTS IDX_WEBSITE_PAGES_STATUS ON website_pages(website_id, status);
      CREATE TABLE IF NOT EXISTS website_sections (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), page_id uuid NOT NULL REFERENCES website_pages(id) ON DELETE CASCADE,
        section_key varchar(120) NOT NULL, type varchar(80) NOT NULL, content jsonb NOT NULL DEFAULT '{}',
        status varchar(30) NOT NULL DEFAULT 'DRAFT', sort_order integer NOT NULL DEFAULT 0, created_by uuid NOT NULL, updated_by uuid,
        published_at timestamp, created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW(),
        UNIQUE(page_id, section_key)
      );
      CREATE INDEX IF NOT EXISTS IDX_WEBSITE_SECTIONS_STATUS ON website_sections(page_id, status);
      CREATE TABLE IF NOT EXISTS website_languages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), website_id uuid NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
        code varchar(20) NOT NULL, name varchar(80) NOT NULL, direction varchar(3) NOT NULL DEFAULT 'ltr',
        enabled boolean NOT NULL DEFAULT TRUE, is_default boolean NOT NULL DEFAULT FALSE, sort_order integer NOT NULL DEFAULT 0,
        created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW(), UNIQUE(website_id, code)
      );
      CREATE TABLE IF NOT EXISTS website_navigation (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), website_id uuid NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
        location varchar(20) NOT NULL, label jsonb NOT NULL DEFAULT '{}', href varchar(500) NOT NULL,
        target varchar(20) NOT NULL DEFAULT '_self', sort_order integer NOT NULL DEFAULT 0, enabled boolean NOT NULL DEFAULT TRUE,
        created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS website_seo (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), website_id uuid NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
        page_id uuid REFERENCES website_pages(id) ON DELETE CASCADE, locale varchar(20) NOT NULL DEFAULT 'en',
        meta_title varchar(255), meta_description text, canonical_url varchar(500), og_title varchar(255), og_description text,
        og_image text, robots varchar(100) NOT NULL DEFAULT 'index,follow', created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW(),
        UNIQUE(website_id, page_id, locale)
      );
    `);

    const permissions = [
      ["website", "website.view", "View website content"],
      ["website", "website.create", "Create website content"],
      ["website", "website.update", "Update website content"],
      ["website", "website.delete", "Delete website content"],
      ["website", "website.publish", "Publish website content"],
      ["website", "website.settings", "Manage website settings"],
      ["website", "website.media", "Manage website media"],
      ["website", "website.localization", "Manage website localization"],
      ["website", "website.seo", "Manage website SEO"],
      ["website", "website.preview", "Preview website drafts"],
    ];
    for (const [module, key, description] of permissions) {
      await queryRunner.query(`INSERT INTO permissions(id,module,permission_key,description,created_at) VALUES($1,$2,$3,$4,NOW()) ON CONFLICT(permission_key) DO NOTHING`, [uuid(), module, key, description]);
    }
    await queryRunner.query(`
      INSERT INTO role_permissions(id, role_id, permission_id, created_at)
      SELECT gen_random_uuid(), r.id, p.id, NOW() FROM roles r CROSS JOIN permissions p
      WHERE r.name = 'WORKSPACE_OWNER' AND p.permission_key LIKE 'website.%'
      ON CONFLICT(role_id, permission_id) DO NOTHING
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`DROP TABLE IF EXISTS website_seo, website_navigation, website_languages, website_sections, website_pages, websites CASCADE`);
    await queryRunner.query(`DELETE FROM permissions WHERE permission_key LIKE 'website.%'`);
  }
}
