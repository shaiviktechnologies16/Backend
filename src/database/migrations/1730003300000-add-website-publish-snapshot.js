export class AddWebsitePublishSnapshot1730003300000 {
  name = "AddWebsitePublishSnapshot1730003300000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS previous_published_snapshot jsonb;
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS last_published_at timestamp;
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE websites
        DROP COLUMN IF EXISTS last_published_at,
        DROP COLUMN IF EXISTS previous_published_snapshot;
    `);
  }
}
