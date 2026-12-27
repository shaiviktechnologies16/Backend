export class CreatePlanAiModels1730005500000 {
  name = "CreatePlanAiModels1730005500000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "plan_ai_models" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "plan_id" uuid NOT NULL,
        "ai_model_id" uuid NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "UQ_plan_ai_models_plan_model" UNIQUE ("plan_id", "ai_model_id"),
        CONSTRAINT "FK_plan_ai_models_plan" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_plan_ai_models_ai_model" FOREIGN KEY ("ai_model_id") REFERENCES "ai_models"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_plan_ai_models_plan_id"
      ON "plan_ai_models" ("plan_id")
    `);

    // Seed default active (non-Qwen) models per existing plan only if that plan
    // does not yet have any explicit model assignments configured.
    const plans = await queryRunner.query(
      `SELECT id, code, slug, name, display_order, price_monthly
       FROM plans
       WHERE is_archived = false
       ORDER BY display_order ASC, price_monthly ASC`,
    );

    const activeModels = await queryRunner.query(
      `SELECT id, model, display_name, capability
       FROM ai_models
       WHERE status = 'ACTIVE'
         AND model NOT ILIKE '%qwen%'
         AND display_name NOT ILIKE '%qwen%'
       ORDER BY display_name ASC`,
    );

    if (activeModels.length === 0) {
      return;
    }

    const pickByKeywords = (keywords) =>
      activeModels.filter((m) => {
        const hay = `${m.model} ${m.display_name}`.toLowerCase();
        return keywords.some((kw) => hay.includes(kw));
      });

    const freeModels = pickByKeywords([
      "nemotron-3-nano-omni",
      "nomic-embed-text",
    ]);
    const starterModels = pickByKeywords([
      "nemotron-3-nano-omni",
      "nemotron-3.5-super-vl",
      "nemotron-3-embed-1b",
      "nomic-embed-text",
    ]);

    for (const plan of plans) {
      const existing = await queryRunner.query(
        `SELECT 1 FROM plan_ai_models WHERE plan_id = $1 LIMIT 1`,
        [plan.id],
      );
      if (existing.length > 0) {
        continue;
      }

      const code = String(plan.code || "").toUpperCase();
      const slug = String(plan.slug || "").toLowerCase();
      const name = String(plan.name || "").toUpperCase();
      const price = Number(plan.price_monthly ?? 0);

      let modelsToAssign = activeModels;
      if (
        code === "FREE" ||
        code === "F-00" ||
        slug === "free" ||
        name === "FREE" ||
        price <= 0
      ) {
        modelsToAssign = freeModels.length > 0 ? freeModels : activeModels;
      } else if (
        code === "STARTER" ||
        code === "S-001" ||
        slug === "starter" ||
        name === "STARTER"
      ) {
        modelsToAssign =
          starterModels.length > 0 ? starterModels : activeModels;
      } else {
        // Business, Premium, and higher custom tiers receive all active models by default
        modelsToAssign = activeModels;
      }

      for (const model of modelsToAssign) {
        await queryRunner.query(
          `INSERT INTO plan_ai_models (plan_id, ai_model_id)
           VALUES ($1, $2)
           ON CONFLICT (plan_id, ai_model_id) DO NOTHING`,
          [plan.id, model.id],
        );
      }
    }
  }

  async down(queryRunner) {
    await queryRunner.query(`DROP TABLE IF EXISTS "plan_ai_models"`);
  }
}
