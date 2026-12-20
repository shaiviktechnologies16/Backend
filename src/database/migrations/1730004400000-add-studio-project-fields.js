export class AddStudioProjectFields1730004400000 {
  name = "AddStudioProjectFields1730004400000";

  async up(queryRunner) {
    const newFields = [
      { key: "project1Title", label: "Project 1 (Featured) title", type: "text", required: false, localized: false, order: 31 },
      { key: "project1Category", label: "Project 1 category", type: "text", required: false, localized: false, order: 32 },
      { key: "project1Description", label: "Project 1 description", type: "multiline", required: false, localized: false, order: 33 },
      { key: "project1Capabilities", label: "Project 1 capabilities (one per line)", type: "multiline", required: false, localized: false, order: 34 },
      { key: "project1Tech", label: "Project 1 tech stack (comma-separated)", type: "text", required: false, localized: false, order: 35 },
      { key: "project1Url", label: "Project 1 live URL (optional)", type: "url", required: false, localized: false, order: 36 },
      { key: "project1Image", label: "Project 1 (Featured) image", type: "image", required: false, localized: false, order: 37 },

      { key: "project2Title", label: "Project 2 title", type: "text", required: false, localized: false, order: 38 },
      { key: "project2Category", label: "Project 2 category", type: "text", required: false, localized: false, order: 39 },
      { key: "project2Description", label: "Project 2 description", type: "multiline", required: false, localized: false, order: 40 },
      { key: "project2Capabilities", label: "Project 2 capabilities (one per line)", type: "multiline", required: false, localized: false, order: 41 },
      { key: "project2Tech", label: "Project 2 tech stack (comma-separated)", type: "text", required: false, localized: false, order: 42 },
      { key: "project2Url", label: "Project 2 live URL (optional)", type: "url", required: false, localized: false, order: 43 },
      { key: "project2Image", label: "Project 2 image", type: "image", required: false, localized: false, order: 44 },

      { key: "project3Title", label: "Project 3 title", type: "text", required: false, localized: false, order: 45 },
      { key: "project3Category", label: "Project 3 category", type: "text", required: false, localized: false, order: 46 },
      { key: "project3Description", label: "Project 3 description", type: "multiline", required: false, localized: false, order: 47 },
      { key: "project3Capabilities", label: "Project 3 capabilities (one per line)", type: "multiline", required: false, localized: false, order: 48 },
      { key: "project3Tech", label: "Project 3 tech stack (comma-separated)", type: "text", required: false, localized: false, order: 49 },
      { key: "project3Url", label: "Project 3 live URL (optional)", type: "url", required: false, localized: false, order: 50 },
      { key: "project3Image", label: "Project 3 image", type: "image", required: false, localized: false, order: 51 },
    ];

    const modules = await queryRunner.query(
      `SELECT id, field_definitions FROM website_modules WHERE module_key = 'studio-content'`
    );

    for (const mod of modules) {
      const existing = Array.isArray(mod.field_definitions) ? mod.field_definitions : [];
      const existingKeys = new Set(existing.map((f) => f.key));
      const merged = [...existing];
      for (const field of newFields) {
        if (!existingKeys.has(field.key)) {
          merged.push(field);
        }
      }
      await queryRunner.query(
        `UPDATE website_modules SET field_definitions = $1::jsonb, updated_at = NOW() WHERE id = $2`,
        [JSON.stringify(merged), mod.id]
      );
    }

    const defaultProjectData = {
      project1Title: "Shaivik AI Platform",
      project1Category: "Multi-Tenant AI SaaS Platform",
      project1Description:
        "Built a multi-tenant AI SaaS platform with workspace isolation, RAG knowledge search, AI agents, and embeddable streaming chat.",
      project1Capabilities:
        "Multi-tenant SaaS architecture\nAI agents\nKnowledge / RAG\nEmbeddable chat\nWorkspace management",
      project1Tech: "Node.js, Next.js, React, PostgreSQL",

      project2Title: "HungryFood",
      project2Category: "Food Delivery Platform",
      project2Description:
        "End-to-end food ordering, kitchen dispatch, and delivery platform for growing restaurant brands.",
      project2Capabilities:
        "Customer ordering app\nVendor dashboard\nLive order tracking",
      project2Tech: "PHP, Laravel, Flutter, React, MySQL",

      project3Title: "Multivendor",
      project3Category: "Multivendor E-Commerce Platform",
      project3Description:
        "Scalable multi-seller marketplace supporting vendor onboarding, unified checkout, and order fulfillment.",
      project3Capabilities:
        "Vendor onboarding\nUnified checkout\nOrder fulfillment",
      project3Tech: "PHP, Laravel, Flutter, MySQL",
    };

    const entries = await queryRunner.query(
      `SELECT id, content, published_content
       FROM website_content_entries
       WHERE collection = 'studio-content' AND COALESCE(theme_key, '') = 'shaivik-studio-v2'`
    );

    for (const entry of entries) {
      const nextContent = { ...defaultProjectData, ...(entry.content || {}) };
      const nextPublished = { ...defaultProjectData, ...(entry.published_content || {}) };
      await queryRunner.query(
        `UPDATE website_content_entries
         SET content = $1::jsonb, published_content = $2::jsonb, updated_at = NOW()
         WHERE id = $3`,
        [JSON.stringify(nextContent), JSON.stringify(nextPublished), entry.id]
      );
    }
  }

  async down(queryRunner) {
    const removeKeys = new Set([
      "project1Title", "project1Category", "project1Description", "project1Capabilities", "project1Tech", "project1Url", "project1Image",
      "project2Title", "project2Category", "project2Description", "project2Capabilities", "project2Tech", "project2Url", "project2Image",
      "project3Title", "project3Category", "project3Description", "project3Capabilities", "project3Tech", "project3Url", "project3Image",
    ]);

    const modules = await queryRunner.query(
      `SELECT id, field_definitions FROM website_modules WHERE module_key = 'studio-content'`
    );
    for (const mod of modules) {
      const existing = Array.isArray(mod.field_definitions) ? mod.field_definitions : [];
      const filtered = existing.filter((f) => !removeKeys.has(f.key));
      await queryRunner.query(
        `UPDATE website_modules SET field_definitions = $1::jsonb, updated_at = NOW() WHERE id = $2`,
        [JSON.stringify(filtered), mod.id]
      );
    }
  }
}
