export class RestoreShaivikClassicTheme1730004100000 {
  name = "RestoreShaivikClassicTheme1730004100000";

  async up(queryRunner) {
    await queryRunner.query(`
      INSERT INTO website_themes (
        key, name, description, category, industry, version, status,
        is_system_theme, is_default, renderer_type, renderer_key, preview_url,
        manifest, design_tokens
      ) VALUES (
        'shaivik-current',
        'Shaivik Classic',
        'The existing Shaivik Technologies production website presentation.',
        'corporate',
        'technology',
        '1.0.0',
        'ACTIVE',
        true,
        true,
        'external',
        NULL,
        'https://www.shaiviktechnologies.in/',
        '{"pages":["home","services","solutions","projects","developers","contact"],"sections":{"home":["hero","services","solutions","portfolio","technology","contact"]}}'::jsonb,
        '{"colors":{"primary":"#0867F2","secondary":"#06C8E8","background":"#FFFFFF","surface":"#F7F9FC","text":"#111827","mutedText":"#667085"},"typography":{"headingFont":"Inter","bodyFont":"Inter"}}'::jsonb
      )
      ON CONFLICT (key) DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        version = EXCLUDED.version,
        status = 'ACTIVE',
        is_system_theme = true,
        is_default = true,
        renderer_type = EXCLUDED.renderer_type,
        renderer_key = EXCLUDED.renderer_key,
        preview_url = EXCLUDED.preview_url,
        manifest = EXCLUDED.manifest,
        design_tokens = EXCLUDED.design_tokens;
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      UPDATE websites
      SET active_theme_id = NULL
      WHERE active_theme_id IN (SELECT id FROM website_themes WHERE key = 'shaivik-current');

      UPDATE websites
      SET draft_theme_id = NULL
      WHERE draft_theme_id IN (SELECT id FROM website_themes WHERE key = 'shaivik-current');

      DELETE FROM website_themes WHERE key = 'shaivik-current';
    `);
  }
}
