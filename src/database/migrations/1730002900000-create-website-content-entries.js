export class CreateWebsiteContentEntries1730002900000 {
  name = "CreateWebsiteContentEntries1730002900000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS website_content_entries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        website_id uuid NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
        collection varchar(50) NOT NULL,
        name varchar(255) NOT NULL,
        slug varchar(180) NOT NULL,
        content jsonb NOT NULL DEFAULT '{}',
        status varchar(30) NOT NULL DEFAULT 'DRAFT',
        sort_order integer NOT NULL DEFAULT 0,
        visible boolean NOT NULL DEFAULT TRUE,
        created_by uuid NOT NULL,
        updated_by uuid,
        published_at timestamp,
        created_at timestamp NOT NULL DEFAULT NOW(),
        updated_at timestamp NOT NULL DEFAULT NOW(),
        UNIQUE(website_id, collection, slug)
      );
      CREATE INDEX IF NOT EXISTS IDX_WEBSITE_CONTENT_COLLECTION ON website_content_entries(website_id, collection, status);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`DROP TABLE IF EXISTS website_content_entries`);
  }
}
