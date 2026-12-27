import { AppError } from "../../../../../common/errors/AppError.js";

export class OrganizationModelEntitlementService {
  constructor({ dataSource }) {
    this.dataSource = dataSource;
  }

  /**
   * Helper to ensure canonical default models exist in `ai_models` table.
   */
  async ensureDefaultModelsExist(runner = this.dataSource) {
    const defaultModels = [
      {
        provider: "openai",
        model: "nvidia/nemotron-3-super-120b-a12b:free",
        display_name: "Nemotron 3 Super 120B",
        capability: "CHAT",
        description:
          "Primary high-capacity conversational and reasoning model by NVIDIA via OpenRouter",
        status: "ACTIVE",
      },
      {
        provider: "openai",
        model: "nvidia/nemotron-3.5-super-vl:free",
        display_name: "Nemotron 3.5 Super VL",
        capability: "CHAT",
        description:
          "Multimodal vision-language model with tool calling by NVIDIA via OpenRouter",
        status: "ACTIVE",
      },
      {
        provider: "openai",
        model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        display_name: "Nemotron 3 Nano Omni Reasoning",
        capability: "CHAT",
        description:
          "Fast reasoning model by NVIDIA via OpenRouter",
        status: "ACTIVE",
      },
      {
        provider: "openai",
        model: "nvidia/nemotron-3-embed-1b:free",
        display_name: "Nemotron 3 Embed 1B",
        capability: "EMBEDDING",
        description:
          "Text embedding model by NVIDIA via OpenRouter for RAG and Knowledge Base",
        status: "ACTIVE",
      },
      {
        provider: "ollama",
        model: "nomic-embed-text:latest",
        display_name: "Nomic Embed Text",
        capability: "EMBEDDING",
        description:
          "High performance text embedding model for RAG and Knowledge Base",
        status: "ACTIVE",
      },
    ];

    for (const item of defaultModels) {
      const existing = await runner.query(
        "SELECT id, status FROM ai_models WHERE model = $1 OR model ILIKE $2 LIMIT 1",
        [item.model, `%${item.model}%`],
      );

      if (existing.length === 0) {
        await runner.query(
          `INSERT INTO ai_models (provider, model, display_name, capability, description, status)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT DO NOTHING`,
          [
            item.provider,
            item.model,
            item.display_name,
            item.capability,
            item.description,
            item.status,
          ],
        );
      } else if (existing[0].status !== "ACTIVE") {
        await runner.query(
          "UPDATE ai_models SET status = 'ACTIVE' WHERE id = $1",
          [existing[0].id],
        );
      }
    }
  }

  /**
   * Resolve entitled AI models for a specific plan code, ID, or slug.
   * Uses explicit mappings from `plan_ai_models` when configured for the plan;
   * otherwise falls back to active non-Qwen models so purchases always assign models.
   */
  async getEntitledModelsForPlan(planCodeOrId, runner = this.dataSource) {
    await this.ensureDefaultModelsExist(runner);

    const identifier = String(planCodeOrId || "").trim();
    if (identifier) {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          identifier,
        );

      const planRows = await runner.query(
        isUuid
          ? `SELECT id FROM plans WHERE id = $1 LIMIT 1`
          : `SELECT id FROM plans
             WHERE UPPER(code) = UPPER($1)
                OR LOWER(slug) = LOWER($1)
                OR UPPER(name) = UPPER($1)
             LIMIT 1`,
        [identifier],
      );

      if (planRows[0]?.id) {
        try {
          const mappedModels = await runner.query(
            `SELECT m.id, m.provider, m.model, m.display_name, m.capability, m.status
             FROM plan_ai_models pam
             INNER JOIN ai_models m ON m.id = pam.ai_model_id
             WHERE pam.plan_id = $1
               AND m.status = 'ACTIVE'
             ORDER BY m.display_name ASC`,
            [planRows[0].id],
          );

          if (mappedModels.length > 0) {
            return mappedModels;
          }
        } catch (err) {
          // If plan_ai_models table does not exist yet in an older environment,
          // fall back gracefully to active non-Qwen models.
          console.warn(
            "[MODEL ENTITLEMENT] plan_ai_models lookup skipped:",
            err?.message || err,
          );
        }
      }
    }

    return runner.query(
      `SELECT id, provider, model, display_name, capability, status
       FROM ai_models
       WHERE status = 'ACTIVE'
         AND model NOT ILIKE '%qwen%'
         AND display_name NOT ILIKE '%qwen%'
       ORDER BY display_name ASC`,
    );
  }

  /**
   * Synchronize organization model access records based on active subscription plan.
   *
   * @param {Object} params
   * @param {string} params.organizationId
   * @param {string} [params.planCode]
   * @param {string} [params.planId]
   * @param {boolean} [params.strict=false] - When true (plan purchase/change), remove models not in the target plan
   * @param {Object} [params.runner] - Optional database query runner / entity manager
   */
  async syncOrganizationModelEntitlements({
    organizationId,
    planCode = null,
    planId = null,
    strict = false,
    runner = null,
  }) {
    if (!organizationId) {
      throw new AppError(
        "Organization ID is required for model entitlement sync.",
        400,
        "ORGANIZATION_ID_REQUIRED",
      );
    }

    const db = runner || this.dataSource;

    let targetPlanCode = planId || planCode;

    if (!targetPlanCode) {
      const subPlanRes = await db.query(
        `SELECT s.plan_id, p.code, p.slug, p.name
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
         WHERE s.organization_id = $1 AND s.status = 'ACTIVE'
         ORDER BY s.updated_at DESC LIMIT 1`,
        [organizationId],
      );

      if (subPlanRes[0]) {
        targetPlanCode = subPlanRes[0].plan_id || subPlanRes[0].code;
      }
    }

    if (!targetPlanCode) {
      const orgPlanRes = await db.query(
        `SELECT o.plan_id, p.code, p.slug, p.name
         FROM organizations o
         LEFT JOIN plans p ON p.id = o.plan_id
         WHERE o.id = $1 LIMIT 1`,
        [organizationId],
      );

      if (orgPlanRes[0]) {
        targetPlanCode = orgPlanRes[0].plan_id || orgPlanRes[0].code || "FREE";
      }
    }

    if (!targetPlanCode) {
      targetPlanCode = "FREE";
    }

    const entitledModels = await this.getEntitledModelsForPlan(
      targetPlanCode,
      db,
    );

    const entitledModelIds = entitledModels.map((m) => m.id);

    // Remove deprecated Qwen model assignments from the organization
    await db.query(
      `DELETE FROM organization_model_access oma
       USING ai_models m
       WHERE oma.ai_model_id = m.id
         AND oma.organization_id = $1
         AND (m.model ILIKE '%qwen%' OR m.display_name ILIKE '%qwen%')`,
      [organizationId],
    );

    if (strict && entitledModelIds.length > 0) {
      await db.query(
        `DELETE FROM organization_model_access
         WHERE organization_id = $1
           AND NOT (ai_model_id = ANY($2::uuid[]))`,
        [organizationId, entitledModelIds],
      );
    }

    if (entitledModelIds.length > 0) {
      for (const modelId of entitledModelIds) {
        await db.query(
          `INSERT INTO organization_model_access (organization_id, ai_model_id)
           VALUES ($1, $2)
           ON CONFLICT (organization_id, ai_model_id) DO NOTHING`,
          [organizationId, modelId],
        );
      }
    }

    // Manual administrator model assignments persist between plan changes
    // (non-strict sync only adds missing plan models and removes deprecated Qwen models).
    return {
      organizationId,
      planCode: targetPlanCode,
      assignedCount: entitledModels.length,
      assignedModels: entitledModels.map((m) => ({
        id: m.id,
        model: m.model,
        displayName: m.display_name,
        capability: m.capability,
      })),
    };
  }
}
