export class AddStudioFeaturedProjectPriority1730004500000 {
  name = "AddStudioFeaturedProjectPriority1730004500000";

  async up(queryRunner) {
    const newField = {
      key: "featuredProject",
      label: "Featured / Priority project (shown as large top card)",
      type: "select",
      options: ["Project 1", "Project 2", "Project 3"],
      required: false,
      localized: false,
      order: 30,
    };

    const modules = await queryRunner.query(
      `SELECT id, field_definitions FROM website_modules WHERE module_key = 'studio-content'`
    );

    for (const mod of modules) {
      const existing = Array.isArray(mod.field_definitions) ? mod.field_definitions : [];
      if (!existing.some((f) => f.key === "featuredProject")) {
        const merged = [...existing, newField];
        await queryRunner.query(
          `UPDATE website_modules SET field_definitions = $1::jsonb, updated_at = NOW() WHERE id = $2`,
          [JSON.stringify(merged), mod.id]
        );
      }
    }

    const entries = await queryRunner.query(
      `SELECT id, content, published_content
       FROM website_content_entries
       WHERE collection = 'studio-content' AND COALESCE(theme_key, '') = 'shaivik-studio-v2'`
    );

    for (const entry of entries) {
      const content = entry.content || {};
      const published = entry.published_content || {};
      const nextContent = content.featuredProject
        ? content
        : { ...content, featuredProject: "Project 1" };
      const nextPublished = published.featuredProject
        ? published
        : { ...published, featuredProject: "Project 1" };
      await queryRunner.query(
        `UPDATE website_content_entries
         SET content = $1::jsonb, published_content = $2::jsonb, updated_at = NOW()
         WHERE id = $3`,
        [JSON.stringify(nextContent), JSON.stringify(nextPublished), entry.id]
      );
    }
  }

  async down(queryRunner) {
    const modules = await queryRunner.query(
      `SELECT id, field_definitions FROM website_modules WHERE module_key = 'studio-content'`
    );
    for (const mod of modules) {
      const existing = Array.isArray(mod.field_definitions) ? mod.field_definitions : [];
      const filtered = existing.filter((f) => f.key !== "featuredProject");
      await queryRunner.query(
        `UPDATE website_modules SET field_definitions = $1::jsonb, updated_at = NOW() WHERE id = $2`,
        [JSON.stringify(filtered), mod.id]
      );
    }
  }
}
