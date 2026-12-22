#!/usr/bin/env node
/**
 * One-time versioned encryption key rotation script (SEC-004).
 *
 * Rotates:
 *   - AGENT_TOOL_ENCRYPTION_KEY  -> workspace_api_keys.encrypted_value
 *   - API_KEY_ENCRYPTION_SECRET  -> platform_api_keys, admin_two_factor_auth,
 *                                   payment_applications, payment_provider_configs,
 *                                   platform_configs (where is_secret = true)
 *
 * Usage:
 *   OLD_AGENT_TOOL_ENCRYPTION_KEY=... NEW_AGENT_TOOL_ENCRYPTION_KEY=... \
 *   OLD_API_KEY_ENCRYPTION_SECRET=... NEW_API_KEY_ENCRYPTION_SECRET=... \
 *   node scripts/rotate-encryption-keys.js --dry-run
 *
 *   ... node scripts/rotate-encryption-keys.js --execute --confirm-backup
 *
 * NEVER prints secret keys or decrypted plaintext values.
 */
import { pathToFileURL } from "node:url";
import { ApiKeyEncryptionService } from "../src/features/workspace/api-keys/infrastructure/security/api-key-encryption.service.js";
import { PlatformApiKeyEncryptionService } from "../src/features/platform/api-keys/infrastructure/security/platform-api-key-encryption.service.js";

const TARGETS = Object.freeze([
  { keyGroup: "AGENT_TOOL", table: "workspace_api_keys", pk: "id", column: "encrypted_value" },
  { keyGroup: "API_KEY", table: "platform_api_keys", pk: "id", column: "encrypted_value" },
  { keyGroup: "API_KEY", table: "admin_two_factor_auth", pk: "user_id", column: "secret_encrypted" },
  { keyGroup: "API_KEY", table: "payment_applications", pk: "id", column: "webhook_secret_encrypted" },
  { keyGroup: "API_KEY", table: "payment_applications", pk: "id", column: "previous_webhook_secret_encrypted" },
  { keyGroup: "API_KEY", table: "payment_provider_configs", pk: "id", column: "key_id_encrypted" },
  { keyGroup: "API_KEY", table: "payment_provider_configs", pk: "id", column: "key_secret_encrypted" },
  { keyGroup: "API_KEY", table: "payment_provider_configs", pk: "id", column: "webhook_secret_encrypted" },
  { keyGroup: "API_KEY", table: "payment_provider_configs", pk: "id", column: "previous_webhook_secret_encrypted" },
  { keyGroup: "API_KEY", table: "payment_provider_configs", pk: "id", column: "config_encrypted" },
  {
    keyGroup: "API_KEY",
    table: "platform_configs",
    pk: "id",
    column: "config_value",
    extraWhere: "is_secret = true",
    allowPlainLegacy: true,
  },
]);

function looksLikeCiphertext(value) {
  if (typeof value !== "string") return false;
  const raw = value.startsWith("v2:") ? value.slice(3) : value;
  const parts = raw.split(":");
  if (parts.length !== 2 && parts.length !== 3) return false;
  return parts.every((p) => p.length > 0 && /^[0-9a-fA-F]+$/.test(p));
}

export async function runKeyRotation({
  dataSource,
  oldAgentKey,
  newAgentKey,
  oldApiSecret,
  newApiSecret,
  execute = false,
  batchSize = 100,
}) {
  if (!oldAgentKey || !newAgentKey || !oldApiSecret || !newApiSecret) {
    throw new Error(
      "Required env vars missing: OLD_AGENT_TOOL_ENCRYPTION_KEY, NEW_AGENT_TOOL_ENCRYPTION_KEY, OLD_API_KEY_ENCRYPTION_SECRET, NEW_API_KEY_ENCRYPTION_SECRET.",
    );
  }
  if (!/^[0-9a-fA-F]{64}$/.test(newAgentKey)) {
    throw new Error("NEW_AGENT_TOOL_ENCRYPTION_KEY must be a 64-character hex string.");
  }
  if (newAgentKey.toLowerCase() === oldAgentKey.toLowerCase()) {
    throw new Error("NEW_AGENT_TOOL_ENCRYPTION_KEY must differ from OLD_AGENT_TOOL_ENCRYPTION_KEY.");
  }
  if (newApiSecret.length < 32) {
    throw new Error("NEW_API_KEY_ENCRYPTION_SECRET must be at least 32 characters.");
  }
  if (newApiSecret === oldApiSecret) {
    throw new Error("NEW_API_KEY_ENCRYPTION_SECRET must differ from OLD_API_KEY_ENCRYPTION_SECRET.");
  }

  const services = {
    AGENT_TOOL: {
      oldSvc: new ApiKeyEncryptionService({ primaryKey: oldAgentKey, writeVersion: "v1" }),
      newSvc: new ApiKeyEncryptionService({ primaryKey: newAgentKey, writeVersion: "v2" }),
    },
    API_KEY: {
      oldSvc: new PlatformApiKeyEncryptionService({ primarySecret: oldApiSecret, writeVersion: "v1" }),
      newSvc: new PlatformApiKeyEncryptionService({ primarySecret: newApiSecret, writeVersion: "v2" }),
    },
  };

  const report = [];

  const executeWork = async (runner) => {
    for (const target of TARGETS) {
      const { oldSvc, newSvc } = services[target.keyGroup];
      const whereParts = [`"${target.column}" IS NOT NULL`, `"${target.column}" != ''`];
      if (target.extraWhere) whereParts.push(target.extraWhere);
      const rows = await runner.query(
        `SELECT "${target.pk}" AS pk, "${target.column}" AS val FROM "${target.table}" WHERE ${whereParts.join(" AND ")} ORDER BY "${target.pk}" ASC`,
      );

      const stats = {
        table: target.table,
        column: target.column,
        keyGroup: target.keyGroup,
        scanned: rows.length,
        alreadyMigrated: 0,
        toMigrate: 0,
        migrated: 0,
        skippedPlain: 0,
        failed: 0,
      };

      for (let i = 0; i < rows.length; i += batchSize) {
        const batch = rows.slice(i, i + batchSize);
        for (const row of batch) {
          const val = String(row.val);

          // Idempotency: skip rows already encrypted with NEW v2 key
          if (newSvc.isV2(val)) {
            try {
              newSvc.decrypt(val);
              stats.alreadyMigrated += 1;
              continue;
            } catch {
              stats.failed += 1;
              if (execute) {
                throw new Error(
                  `ABORT: Existing v2 value failed decryption in ${target.table}.${target.column}`,
                );
              }
              continue;
            }
          }

          if (target.allowPlainLegacy && !looksLikeCiphertext(val)) {
            stats.skippedPlain += 1;
            continue;
          }

          let plainText;
          try {
            plainText = oldSvc.decrypt(val);
          } catch {
            // Check if already re-encrypted without v2 prefix under new key
            try {
              newSvc.decrypt(val);
              stats.alreadyMigrated += 1;
              continue;
            } catch {
              stats.failed += 1;
              if (execute) {
                throw new Error(
                  `ABORT: Decryption failed in ${target.table}.${target.column} (transaction will roll back).`,
                );
              }
              continue;
            }
          }

          const reEncrypted = newSvc.encrypt(plainText);
          // Verify round-trip before persisting
          if (newSvc.decrypt(reEncrypted) !== plainText) {
            stats.failed += 1;
            throw new Error(`ABORT: Round-trip verification failed in ${target.table}.${target.column}`);
          }

          stats.toMigrate += 1;
          if (execute) {
            await runner.query(
              `UPDATE "${target.table}" SET "${target.column}" = $1 WHERE "${target.pk}" = $2`,
              [reEncrypted, row.pk],
            );
            stats.migrated += 1;
          }
        }
      }

      report.push(stats);
    }
  };

  if (execute) {
    await dataSource.transaction(async (manager) => {
      await executeWork(manager);
    });
  } else {
    await executeWork(dataSource);
  }

  return {
    mode: execute ? "EXECUTE" : "DRY_RUN",
    tablesScanned: TARGETS.length,
    totalToMigrate: report.reduce((s, r) => s + r.toMigrate, 0),
    totalMigrated: report.reduce((s, r) => s + r.migrated, 0),
    totalAlreadyMigrated: report.reduce((s, r) => s + r.alreadyMigrated, 0),
    totalSkippedPlain: report.reduce((s, r) => s + r.skippedPlain, 0),
    totalFailed: report.reduce((s, r) => s + r.failed, 0),
    details: report,
  };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isExecute = args.has("--execute");
  const isDryRun = args.has("--dry-run");
  if (!isExecute && !isDryRun) {
    console.error("Specify exactly one mode: --dry-run or --execute --confirm-backup");
    process.exit(1);
  }
  if (isExecute && isDryRun) {
    console.error("Cannot pass both --dry-run and --execute.");
    process.exit(1);
  }
  if (isExecute && !args.has("--confirm-backup")) {
    console.error("Refusing to run --execute without --confirm-backup.");
    process.exit(1);
  }

  const { AppDataSource } = await import("../src/database/datasource.js");
  await AppDataSource.initialize();
  try {
    const summary = await runKeyRotation({
      dataSource: AppDataSource,
      oldAgentKey: process.env.OLD_AGENT_TOOL_ENCRYPTION_KEY,
      newAgentKey: process.env.NEW_AGENT_TOOL_ENCRYPTION_KEY,
      oldApiSecret: process.env.OLD_API_KEY_ENCRYPTION_SECRET,
      newApiSecret: process.env.NEW_API_KEY_ENCRYPTION_SECRET,
      execute: isExecute,
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await AppDataSource.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[KEY_ROTATION_ERROR]", err?.message || "Rotation failed.");
    process.exit(1);
  });
}
