export class AddWebsiteThemeRendererMetadata1730003900000 {
  name = "AddWebsiteThemeRendererMetadata1730003900000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE website_themes
        ADD COLUMN IF NOT EXISTS renderer_type varchar(30) NOT NULL DEFAULT 'internal',
        ADD COLUMN IF NOT EXISTS renderer_key varchar(120);
      UPDATE website_themes
        SET renderer_type='external', preview_url='https://www.shaiviktechnologies.in/', renderer_key=NULL
        WHERE key='shaivik-current';
      UPDATE website_themes
        SET renderer_type='internal', renderer_key='shaivik-studio-v2'
        WHERE key='shaivik-studio-v2';
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`ALTER TABLE website_themes DROP COLUMN IF EXISTS renderer_key, DROP COLUMN IF EXISTS renderer_type;`);
  }
}
