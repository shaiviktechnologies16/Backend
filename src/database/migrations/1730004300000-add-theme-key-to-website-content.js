export class AddThemeKeyToWebsiteContent1730004300000 {
  name = "AddThemeKeyToWebsiteContent1730004300000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE website_content_entries
        ADD COLUMN IF NOT EXISTS theme_key varchar(120);

      ALTER TABLE website_content_entries
        DROP CONSTRAINT IF EXISTS website_content_entries_website_id_collection_slug_key;

      CREATE UNIQUE INDEX IF NOT EXISTS uq_website_content_entries_theme_slug
        ON website_content_entries(website_id, collection, slug, COALESCE(theme_key, ''));

      CREATE INDEX IF NOT EXISTS idx_website_content_theme_key
        ON website_content_entries(website_id, theme_key, collection);
    `);

    const studioFields = [
      { key: "heroEyebrow", label: "Hero eyebrow", type: "text", required: false, localized: false, order: 0 },
      { key: "heroTitle", label: "Hero title", type: "text", required: false, localized: false, order: 1 },
      { key: "heroDescription", label: "Hero description", type: "multiline", required: false, localized: false, order: 2 },
      { key: "primaryCtaLabel", label: "Primary CTA label", type: "text", required: false, localized: false, order: 3 },
      { key: "secondaryCtaLabel", label: "Secondary CTA label", type: "text", required: false, localized: false, order: 4 },
      { key: "proofHighlights", label: "Engineering proof points (one per line)", type: "multiline", required: false, localized: false, order: 5 },
      { key: "whatWeBuildTitle", label: "What We Build title", type: "text", required: false, localized: false, order: 6 },
      { key: "whyShaivikTitle", label: "Why Shaivik title", type: "text", required: false, localized: false, order: 7 },
      { key: "processTitle", label: "Delivery Process title", type: "text", required: false, localized: false, order: 8 },
      { key: "ctaTitle", label: "Bottom CTA title", type: "text", required: false, localized: false, order: 9 },
      { key: "ctaSubtitle", label: "Bottom CTA subtitle", type: "text", required: false, localized: false, order: 10 },
    ];

    const defaultStudioContent = {
      heroEyebrow: "Product • Engineering • AI",
      heroTitle: "We turn business ideas into digital products.",
      heroDescription:
        "A product engineering company that designs, builds and scales web, mobile and AI solutions for modern businesses.",
      primaryCtaLabel: "Discuss Your Project",
      secondaryCtaLabel: "View Our Work",
      proofHighlights:
        "Senior engineering ownership\nMobile · Web · AI under one team\nMulti-tenant & cloud-ready architecture\nDirect founder-led delivery",
      whatWeBuildTitle: "Products & platforms we deliver.",
      whyShaivikTitle: "Senior engineering, built for long-term scale.",
      processTitle: "From architecture to lasting impact.",
      ctaTitle: "Have a product idea?",
      ctaSubtitle: "Let’s discuss how we can build it together.",
    };

    const websites = await queryRunner.query(`SELECT id, created_by FROM websites`);
    for (const site of websites) {
      await queryRunner.query(
        `INSERT INTO website_modules (website_id, module_key, name, description, kind, field_definitions, settings, enabled, sort_order)
         SELECT $1, 'studio-content', 'Studio Theme Content', 'Hero, proof points, and section headings for Shaivik Studio.', 'SINGLETON', $2::jsonb, '{"isCustom":true,"resolvedAction":"keep_as_custom"}'::jsonb, true, 1
         WHERE NOT EXISTS (
           SELECT 1 FROM website_modules WHERE website_id = $1 AND module_key = 'studio-content'
         )`,
        [site.id, JSON.stringify(studioFields)],
      );

      await queryRunner.query(
        `INSERT INTO website_content_entries (
           website_id, collection, name, slug, theme_key, content, published_name, published_content,
           published_visible, is_singleton, status, sort_order, visible, created_by
         )
         SELECT $1, 'studio-content', 'Shaivik Studio Content', 'studio-content', 'shaivik-studio-v2', $2::jsonb,
                'Shaivik Studio Content', $2::jsonb, true, true, 'PUBLISHED', 0, true, $3
         WHERE NOT EXISTS (
           SELECT 1 FROM website_content_entries
           WHERE website_id = $1 AND collection = 'studio-content' AND COALESCE(theme_key, '') = 'shaivik-studio-v2'
         )`,
        [site.id, JSON.stringify(defaultStudioContent), site.created_by || site.id],
      );
    }
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_website_content_theme_key;
      DROP INDEX IF EXISTS uq_website_content_entries_theme_slug;
      ALTER TABLE website_content_entries DROP COLUMN IF EXISTS theme_key;
    `);
  }
}
