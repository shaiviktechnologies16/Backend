import test from "node:test";
import assert from "node:assert/strict";
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateBase32Secret,
  generateRecoveryCodes,
  generateTotpCode,
  hashRecoveryCode,
  verifyTotpCode,
} from "./domain/services/totp.service.js";
import {
  AdminTwoFactorService,
  TWO_FACTOR_AUDIT_ACTIONS,
} from "./application/services/admin-two-factor.service.js";

test("TOTP service supports Base32 round-trip, RFC 6238 generation/skew verification, and otpauth URI", () => {
  const secret = generateBase32Secret(20);
  assert.ok(secret.length >= 32);
  assert.equal(base32Encode(base32Decode(secret)), secret);

  const now = 1700000000000;
  const code = generateTotpCode(secret, now);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code, { timeMs: now }), true);
  // ±1 30s step tolerance
  assert.equal(verifyTotpCode(secret, code, { timeMs: now + 25_000 }), true);
  // Beyond window rejected
  assert.equal(verifyTotpCode(secret, code, { timeMs: now + 120_000 }), false);
  // Invalid code rejected
  assert.equal(verifyTotpCode(secret, "000000", { timeMs: now }), false);

  const uri = buildOtpAuthUri({ secret, email: "admin@shaivik.in" });
  assert.ok(uri.startsWith("otpauth://totp/Shaivik%20Technologies:admin%40shaivik.in?"));
  assert.ok(uri.includes(`secret=${secret}`));
});

test("recovery codes are formatted, hashed, and never stored plaintext", () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  for (const c of codes) {
    assert.match(c, /^[A-F0-9]{4}-[A-F0-9]{4}$/);
    const h = hashRecoveryCode(c);
    assert.match(h, /^[a-f0-9]{64}$/);
    assert.notEqual(h, c);
  }
});

test("AdminTwoFactorService runs full setup -> enable -> recovery -> regenerate -> disable lifecycle with audit logs", async () => {
  const store = new Map();
  const auditLogs = [];
  const encryption = {
    encrypt: (v) => `enc:${v}`,
    decrypt: (v) => String(v || "").replace(/^enc:/, ""),
  };
  const dataSource = {
    query: async (sql, params = []) => {
      if (sql.includes("INSERT INTO payment_audit_logs")) {
        auditLogs.push({ actor: params[0], action: params[1], metadata: params[2] });
        return [];
      }
      if (sql.includes("SELECT user_id, enabled")) {
        const row = store.get(params[0]);
        return row ? [row] : [];
      }
      if (sql.includes("INSERT INTO admin_two_factor_auth")) {
        const existing = store.get(params[0]);
        store.set(params[0], {
          user_id: params[0],
          enabled: existing?.enabled || false,
          secret_encrypted: params[1],
          verified_at: null,
          recovery_codes_hash: existing?.recovery_codes_hash || [],
          updated_at: new Date(),
        });
        return [];
      }
      if (sql.includes("SET enabled = true")) {
        const row = store.get(params[0]);
        store.set(params[0], {
          ...row,
          enabled: true,
          verified_at: new Date(),
          recovery_codes_hash: JSON.parse(params[1]),
          updated_at: new Date(),
        });
        return [];
      }
      if (sql.includes("SET recovery_codes_hash = $2")) {
        const row = store.get(params[0]);
        store.set(params[0], {
          ...row,
          recovery_codes_hash: JSON.parse(params[1]),
          updated_at: new Date(),
        });
        return [];
      }
      if (sql.includes("SET enabled = false")) {
        const row = store.get(params[0]);
        store.set(params[0], {
          ...row,
          enabled: false,
          secret_encrypted: null,
          recovery_codes_hash: [],
          verified_at: null,
          updated_at: new Date(),
        });
        return [];
      }
      if (sql.includes("SET verified_at = NOW()")) {
        const row = store.get(params[0]);
        store.set(params[0], { ...row, verified_at: new Date() });
        return [];
      }
      if (sql.includes("FROM users u")) {
        const row = store.get("admin-1");
        return [{ id: "admin-1", two_factor_enabled: Boolean(row?.enabled) }];
      }
      return [];
    },
  };

  const svc = new AdminTwoFactorService({ dataSource, encryptionService: encryption });
  assert.equal((await svc.getPolicyReadiness()).status, "BLOCKED");

  const setup = await svc.setup("admin-1", "admin@shaivik.in");
  assert.ok(setup.manualEntryKey);
  assert.ok(store.get("admin-1").secret_encrypted.startsWith("enc:"));
  assert.equal(await svc.isEnabled("admin-1"), false);

  // Bad OTP rejected and audited
  await assert.rejects(() => svc.verifyAndEnable("admin-1", "000000"), (err) => err.errorCode === "INVALID_TWO_FACTOR_CODE");
  assert.ok(auditLogs.some((a) => a.action === TWO_FACTOR_AUDIT_ACTIONS.VERIFICATION_FAILED));

  // Valid OTP enables 2FA and returns 8 one-time recovery codes
  const validCode = generateTotpCode(setup.manualEntryKey);
  const enabled = await svc.verifyAndEnable("admin-1", validCode);
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.recoveryCodes.length, 8);
  assert.equal((await svc.getPolicyReadiness()).status, "PASS");

  // One-time recovery code works ONCE and is consumed
  const rc = enabled.recoveryCodes[0];
  const r1 = await svc.verifyCodeOrRecovery("admin-1", rc);
  assert.equal(r1.method, "RECOVERY_CODE");
  assert.equal(r1.remainingCodes, 7);
  await assert.rejects(() => svc.verifyCodeOrRecovery("admin-1", rc), (err) => err.errorCode === "INVALID_TWO_FACTOR_CODE");

  // Regenerate recovery codes invalidates previous codes
  const regen = await svc.regenerateRecoveryCodes("admin-1", generateTotpCode(setup.manualEntryKey));
  assert.equal(regen.recoveryCodes.length, 8);
  await assert.rejects(() => svc.verifyCodeOrRecovery("admin-1", enabled.recoveryCodes[1]), (err) => err.errorCode === "INVALID_TWO_FACTOR_CODE");

  // Disable requires valid code and resets policy to BLOCKED
  await svc.disable("admin-1", generateTotpCode(setup.manualEntryKey));
  assert.equal(await svc.isEnabled("admin-1"), false);
  assert.equal((await svc.getPolicyReadiness()).status, "BLOCKED");

  // Confirm no secret/OTP ever leaked in audit metadata
  const serializedAudits = JSON.stringify(auditLogs);
  assert.equal(serializedAudits.includes(setup.manualEntryKey), false);
  assert.equal(serializedAudits.includes(validCode), false);
});
