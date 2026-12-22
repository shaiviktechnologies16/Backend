import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { ApiKeyEncryptionService } from "./workspace/api-keys/infrastructure/security/api-key-encryption.service.js";
import { PlatformApiKeyEncryptionService } from "./platform/api-keys/infrastructure/security/platform-api-key-encryption.service.js";
import { runKeyRotation } from "../../scripts/rotate-encryption-keys.js";

function createFakeDb(seedRows) {
  const store = structuredClone(seedRows);
  const runner = {
    query: async (sql, params = []) => {
      const mSel = sql.match(/SELECT "([^"]+)" AS pk, "([^"]+)" AS val FROM "([^"]+)"/);
      if (mSel) {
        const [, pk, col, table] = mSel;
        return (store[table] || [])
          .filter((r) => r[col] !== null && r[col] !== undefined && r[col] !== "")
          .filter((r) => !sql.includes("is_secret = true") || r.is_secret === true)
          .map((r) => ({ pk: r[pk], val: r[col] }));
      }
      const mUpd = sql.match(/UPDATE "([^"]+)" SET "([^"]+)" = \$1 WHERE "([^"]+)" = \$2/);
      if (mUpd) {
        const [, table, col, pk] = mUpd;
        const row = (store[table] || []).find((r) => r[pk] === params[1]);
        if (row) row[col] = params[0];
        return [];
      }
      return [];
    },
  };
  return {
    store,
    query: runner.query,
    transaction: async (fn) => {
      const snapshot = structuredClone(store);
      try {
        return await fn(runner);
      } catch (err) {
        for (const k of Object.keys(store)) delete store[k];
        Object.assign(store, snapshot);
        throw err;
      }
    },
  };
}

test("SEC-004 rotation: migrates v1->v2, verifies decryption, skips already-v2, is idempotent, handles wrong key, never logs plaintext", async () => {
  const oldAgentKey = crypto.randomBytes(32).toString("hex");
  const newAgentKey = crypto.randomBytes(32).toString("hex");
  const oldApiSecret = `old_${crypto.randomBytes(24).toString("hex")}`;
  const newApiSecret = `new_${crypto.randomBytes(24).toString("hex")}`;

  const oldWs = new ApiKeyEncryptionService({ primaryKey: oldAgentKey, writeVersion: "v1" });
  const newWs = new ApiKeyEncryptionService({ primaryKey: newAgentKey, writeVersion: "v2" });
  const oldPl = new PlatformApiKeyEncryptionService({ primarySecret: oldApiSecret, writeVersion: "v1" });
  const newPl = new PlatformApiKeyEncryptionService({ primarySecret: newApiSecret, writeVersion: "v2" });

  // 1-2. Legacy v1 and already-migrated v2 coexist safely
  const db = createFakeDb({
    workspace_api_keys: [
      { id: "ws-1", encrypted_value: oldWs.encrypt("SECRET_WS_PLAINTEXT_1") },
      { id: "ws-2", encrypted_value: newWs.encrypt("SECRET_WS_ALREADY_V2") },
    ],
    platform_api_keys: [
      { id: "pl-1", encrypted_value: oldPl.encrypt("SECRET_PL_PLAINTEXT_1") },
    ],
    admin_two_factor_auth: [
      { user_id: "u-1", secret_encrypted: oldPl.encrypt("JBSWY3DPEHPK3PXP") },
    ],
    payment_applications: [
      { id: "app-1", webhook_secret_encrypted: oldPl.encrypt("whsec_live_plain"), previous_webhook_secret_encrypted: null },
    ],
    payment_provider_configs: [
      {
        id: "cfg-1",
        key_id_encrypted: oldPl.encrypt("rzp_live_key"),
        key_secret_encrypted: oldPl.encrypt("rzp_live_secret"),
        webhook_secret_encrypted: oldPl.encrypt("rzp_wh_secret"),
        previous_webhook_secret_encrypted: null,
        config_encrypted: oldPl.encrypt('{"mid":"MID1"}'),
      },
    ],
    platform_configs: [
      { id: "pc-1", is_secret: true, config_value: oldPl.encrypt("ollama_secret_123") },
      { id: "pc-2", is_secret: true, config_value: "plain-non-cipher-entry" },
    ],
  });

  const capturedLogs = [];
  const origLog = console.log;
  console.log = (...args) => capturedLogs.push(args.join(" "));
  try {
    // Dry run does not mutate DB
    const dry = await runKeyRotation({
      dataSource: db,
      oldAgentKey,
      newAgentKey,
      oldApiSecret,
      newApiSecret,
      execute: false,
    });
    assert.equal(dry.mode, "DRY_RUN");
    assert.equal(dry.totalAlreadyMigrated, 1);
    assert.equal(dry.totalSkippedPlain, 1);
    assert.equal(dry.totalFailed, 0);
    assert.equal(dry.totalToMigrate, 9);
    assert.equal(db.store.workspace_api_keys[0].encrypted_value.startsWith("v2:"), false);

    // Execute rotates all 9 v1 rows to v2
    const exec1 = await runKeyRotation({
      dataSource: db,
      oldAgentKey,
      newAgentKey,
      oldApiSecret,
      newApiSecret,
      execute: true,
    });
    assert.equal(exec1.totalMigrated, 9);
    assert.equal(exec1.totalAlreadyMigrated, 1);
    assert.equal(exec1.totalFailed, 0);

    // Verify new keys decrypt every rotated row accurately
    assert.equal(newWs.decrypt(db.store.workspace_api_keys[0].encrypted_value), "SECRET_WS_PLAINTEXT_1");
    assert.equal(newWs.decrypt(db.store.workspace_api_keys[1].encrypted_value), "SECRET_WS_ALREADY_V2");
    assert.equal(newPl.decrypt(db.store.platform_api_keys[0].encrypted_value), "SECRET_PL_PLAINTEXT_1");
    assert.equal(newPl.decrypt(db.store.admin_two_factor_auth[0].secret_encrypted), "JBSWY3DPEHPK3PXP");
    assert.equal(newPl.decrypt(db.store.payment_applications[0].webhook_secret_encrypted), "whsec_live_plain");
    assert.equal(newPl.decrypt(db.store.payment_provider_configs[0].key_secret_encrypted), "rzp_live_secret");
    assert.equal(newPl.decrypt(db.store.platform_configs[0].config_value), "ollama_secret_123");
    assert.equal(db.store.platform_configs[1].config_value, "plain-non-cipher-entry");

    // 3. Old key can no longer decrypt rotated v2 payloads
    assert.throws(() => oldWs.decrypt(db.store.workspace_api_keys[0].encrypted_value));
    assert.throws(() => oldPl.decrypt(db.store.payment_provider_configs[0].key_secret_encrypted));

    // 4-6. Idempotent re-run skips all 10 migrated v2 rows
    const exec2 = await runKeyRotation({
      dataSource: db,
      oldAgentKey,
      newAgentKey,
      oldApiSecret,
      newApiSecret,
      execute: true,
    });
    assert.equal(exec2.totalMigrated, 0);
    assert.equal(exec2.totalAlreadyMigrated, 10);
    assert.equal(exec2.totalFailed, 0);

    // 7. No plaintext or keys leaked to logs
    const out = capturedLogs.join("\n");
    for (const secret of ["SECRET_WS_PLAINTEXT_1", "SECRET_PL_PLAINTEXT_1", "JBSWY3DPEHPK3PXP", "rzp_live_secret", oldAgentKey, newAgentKey, oldApiSecret, newApiSecret]) {
      assert.equal(out.includes(secret), false);
    }
  } finally {
    console.log = origLog;
  }

  // Wrong old key rolls back safely on execute
  const badDb = createFakeDb({
    workspace_api_keys: [{ id: "ws-x", encrypted_value: oldWs.encrypt("keep-me") }],
  });
  await assert.rejects(() =>
    runKeyRotation({
      dataSource: badDb,
      oldAgentKey: crypto.randomBytes(32).toString("hex"),
      newAgentKey,
      oldApiSecret,
      newApiSecret,
      execute: true,
    }),
  );
  assert.equal(oldWs.decrypt(badDb.store.workspace_api_keys[0].encrypted_value), "keep-me");
});

test("SEC-004 versioned encryption: legacy fallback decrypts v1 while writing v2", () => {
  const oldHex = crypto.randomBytes(32).toString("hex");
  const newHex = crypto.randomBytes(32).toString("hex");
  const v1 = new ApiKeyEncryptionService({ primaryKey: oldHex, writeVersion: "v1" });
  const dual = new ApiKeyEncryptionService({ primaryKey: newHex, legacyKey: oldHex, writeVersion: "v2" });
  const oldCipher = v1.encrypt("hello-legacy");
  assert.equal(oldCipher.startsWith("v2:"), false);
  assert.equal(dual.decrypt(oldCipher), "hello-legacy");
  const newCipher = dual.encrypt("hello-v2");
  assert.equal(newCipher.startsWith("v2:"), true);
  assert.equal(dual.decrypt(newCipher), "hello-v2");
});
