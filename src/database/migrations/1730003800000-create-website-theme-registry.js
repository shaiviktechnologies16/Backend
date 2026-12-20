const themes = [
  {
    key: "shaivik-current",
    name: "Shaivik Classic",
    description: "The existing Shaivik Technologies production website presentation.",
    version: "1.0.0",
    isDefault: true,
    tokens: { colors: { primary: "#0867F2", secondary: "#06C8E8", background: "#FFFFFF", surface: "#F7F9FC", text: "#111827", mutedText: "#667085" }, typography: { headingFont: "Inter", bodyFont: "Inter" } },
    manifest: { pages: ["home", "services", "solutions", "projects", "developers", "contact"], sections: { home: ["hero", "services", "solutions", "portfolio", "technology", "contact"] } },
  },
  {
    key: "shaivik-studio-v2",
    name: "Shaivik Studio",
    description: "A portfolio-led technology studio design with restrained blue and cyan accents.",
    version: "2.0.0",
    isDefault: false,
    tokens: { colors: { primary: "#0867F2", secondary: "#06C8E8", background: "#FFFFFF", surface: "#F7F9FC", text: "#111827", mutedText: "#667085" }, typography: { headingFont: "Inter", bodyFont: "Inter" }, radius: { small: 8, medium: 16, large: 24 } },
    manifest: { pages: ["home", "services", "solutions", "work", "about", "careers", "contact", "case-study"], sections: { home: ["hero", "trustedBy", "selectedWork", "services", "solutions", "technology", "process", "testimonials", "faq", "cta"] } },
  },
];

export class CreateWebsiteThemeRegistry1730003800000 {
  name = "CreateWebsiteThemeRegistry1730003800000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS website_themes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key varchar(120) NOT NULL UNIQUE,
        name varchar(255) NOT NULL, description text, category varchar(80) NOT NULL DEFAULT 'corporate',
        industry varchar(120) NOT NULL DEFAULT 'technology', thumbnail_url text, preview_url text,
        version varchar(40) NOT NULL DEFAULT '1.0.0', status varchar(30) NOT NULL DEFAULT 'ACTIVE',
        is_system_theme boolean NOT NULL DEFAULT true, is_default boolean NOT NULL DEFAULT false,
        manifest jsonb NOT NULL DEFAULT '{}'::jsonb, design_tokens jsonb NOT NULL DEFAULT '{}'::jsonb,
        customization_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now()
      );
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS active_theme_id uuid;
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS draft_theme_id uuid;
    `);
    for (const theme of themes) {
      await queryRunner.query(
        `INSERT INTO website_themes(key,name,description,category,industry,version,status,is_system_theme,is_default,manifest,design_tokens)
         VALUES($1,$2,$3,'corporate','technology',$4,'ACTIVE',true,$5,$6::jsonb,$7::jsonb)
         ON CONFLICT(key) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,version=EXCLUDED.version,status='ACTIVE',manifest=EXCLUDED.manifest,design_tokens=EXCLUDED.design_tokens`,
        [theme.key, theme.name, theme.description, theme.version, theme.isDefault, JSON.stringify(theme.manifest), JSON.stringify(theme.tokens)],
      );
    }
    await queryRunner.query(`
      UPDATE websites SET active_theme_id=(SELECT id FROM website_themes WHERE key='shaivik-current') WHERE active_theme_id IS NULL;
      UPDATE websites SET draft_theme_id=active_theme_id WHERE draft_theme_id IS NULL;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_websites_active_theme') THEN
          ALTER TABLE websites ADD CONSTRAINT fk_websites_active_theme FOREIGN KEY(active_theme_id) REFERENCES website_themes(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_websites_draft_theme') THEN
          ALTER TABLE websites ADD CONSTRAINT fk_websites_draft_theme FOREIGN KEY(draft_theme_id) REFERENCES website_themes(id) ON DELETE SET NULL;
        END IF;
      END $$;
      CREATE INDEX IF NOT EXISTS idx_website_themes_available ON website_themes(status, category, industry);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE websites DROP CONSTRAINT IF EXISTS fk_websites_active_theme;
      ALTER TABLE websites DROP CONSTRAINT IF EXISTS fk_websites_draft_theme;
      ALTER TABLE websites DROP COLUMN IF EXISTS draft_theme_id, DROP COLUMN IF EXISTS active_theme_id;
      DROP TABLE IF EXISTS website_themes;
    `);
  }
}
