export class RemoveShaivikClassicTheme1730004000000 {
  name = "RemoveShaivikClassicTheme1730004000000";

  async up(queryRunner) {
    await queryRunner.query(`
      UPDATE websites
      SET active_theme_id = NULL
      WHERE active_theme_id IN (SELECT id FROM website_themes WHERE key = 'shaivik-current');

      UPDATE websites
      SET draft_theme_id = NULL
      WHERE draft_theme_id IN (SELECT id FROM website_themes WHERE key = 'shaivik-current');

      UPDATE websites
      SET previous_published_snapshot = jsonb_set(previous_published_snapshot, '{activeThemeId}', 'null'::jsonb, true)
      WHERE previous_published_snapshot->>'activeThemeId' IN (
        SELECT id::text FROM website_themes WHERE key = 'shaivik-current'
      );

      DELETE FROM website_themes WHERE key = 'shaivik-current';
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      INSERT INTO website_themes (
        key, name, description, category, industry, version, status,
        is_system_theme, is_default, manifest, design_tokens
      ) VALUES (
        'shaivik-current', 'Shaivik Classic',
        'The existing Shaivik Technologies production website presentation.',
        'corporate', 'technology', '1.0.0', 'ACTIVE', true, true,
        '{"pages":["home","services","solutions","projects","developers","contact"]}'::jsonb,
        '{"colors":{"primary":"#0867F2","secondary":"#06C8E8"}}'::jsonb
      ) ON CONFLICT (key) DO NOTHING;
    `);
  }
}
