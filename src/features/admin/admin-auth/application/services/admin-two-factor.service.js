import crypto from "node:crypto";
import { AppError } from "../../../../../common/errors/AppError.js";
import {
  buildOtpAuthUri,
  generateBase32Secret,
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyTotpCode,
} from "../../domain/services/totp.service.js";

export const TWO_FACTOR_AUDIT_ACTIONS = Object.freeze({
  ENABLED: "TWO_FACTOR_ENABLED",
  DISABLED: "TWO_FACTOR_DISABLED",
  RECOVERY_USED: "TWO_FACTOR_RECOVERY_USED",
  RECOVERY_REGENERATED: "TWO_FACTOR_RECOVERY_REGENERATED",
  VERIFICATION_FAILED: "TWO_FACTOR_VERIFICATION_FAILED",
});

import { connectRedis } from "../../../../../infrastructure/redis/redis.client.js";

const CHALLENGE_TTL_SECONDS = 10 * 60;
const MAX_CHALLENGE_ATTEMPTS = 5;

export class AdminTwoFactorService {
  constructor({ dataSource, encryptionService, auditFn = null }) {
    this.dataSource = dataSource;
    this.encryption = encryptionService;
    this.auditFn = auditFn;
    this._consumedChallenges = new Map();
    this._challengeAttempts = new Map();
  }

  #pruneChallengeMaps() {
    const now = Date.now();
    for (const [k, exp] of this._consumedChallenges) {
      if (exp <= now) this._consumedChallenges.delete(k);
    }
    for (const [k, entry] of this._challengeAttempts) {
      if (entry.expiresAt <= now) this._challengeAttempts.delete(k);
    }
    if (this._consumedChallenges.size > 5000) this._consumedChallenges.clear();
    if (this._challengeAttempts.size > 5000) this._challengeAttempts.clear();
  }

  async isChallengeConsumed(jti) {
    if (!jti) return true;
    this.#pruneChallengeMaps();
    try {
      const redis = await connectRedis();
      if (redis?.isOpen) {
        return Boolean(await redis.get(`admin:2fa:consumed:${jti}`));
      }
    } catch {
      // Fallback to in-memory map when Redis unavailable in dev/tests
    }
    const exp = this._consumedChallenges.get(jti);
    return Boolean(exp && exp > Date.now());
  }

  async consumeChallenge(jti) {
    if (!jti) return false;
    this.#pruneChallengeMaps();
    try {
      const redis = await connectRedis();
      if (redis?.isOpen) {
        const res = await redis.set(`admin:2fa:consumed:${jti}`, "1", {
          EX: CHALLENGE_TTL_SECONDS,
          NX: true,
        });
        return res === "OK";
      }
    } catch {
      // Fallback to in-memory map
    }
    const exp = this._consumedChallenges.get(jti);
    if (exp && exp > Date.now()) return false;
    this._consumedChallenges.set(jti, Date.now() + CHALLENGE_TTL_SECONDS * 1000);
    return true;
  }

  async recordChallengeAttempt(jti, maxAttempts = MAX_CHALLENGE_ATTEMPTS) {
    if (!jti) return { allowed: false, attempts: maxAttempts + 1 };
    this.#pruneChallengeMaps();
    try {
      const redis = await connectRedis();
      if (redis?.isOpen) {
        const key = `admin:2fa:attempts:${jti}`;
        const count = await redis.incr(key);
        if (count === 1) await redis.expire(key, CHALLENGE_TTL_SECONDS);
        return { allowed: count <= maxAttempts, attempts: count };
      }
    } catch {
      // Fallback to in-memory map
    }
    const now = Date.now();
    const entry = this._challengeAttempts.get(jti) || {
      count: 0,
      expiresAt: now + CHALLENGE_TTL_SECONDS * 1000,
    };
    entry.count += 1;
    this._challengeAttempts.set(jti, entry);
    return { allowed: entry.count <= maxAttempts, attempts: entry.count };
  }

  async #audit(action, { userId, metadata = {} }) {
    try {
      await this.dataSource.query(
        `INSERT INTO payment_audit_logs (actor_user_id, action, metadata) VALUES ($1, $2, $3)`,
        [String(userId || ""), action, JSON.stringify(metadata)],
      );
    } catch {
      // Non-blocking audit persistence
    }
    if (typeof this.auditFn === "function") {
      try {
        await this.auditFn(action, { userId, ...metadata });
      } catch {
        // Non-blocking hook
      }
    }
  }

  async #getRow(userId) {
    const rows = await this.dataSource.query(
      `SELECT user_id, enabled, secret_encrypted, verified_at, recovery_codes_hash, updated_at
       FROM admin_two_factor_auth WHERE user_id = $1 LIMIT 1`,
      [userId],
    );
    return rows[0] || null;
  }

  async isEnabled(userId) {
    const row = await this.#getRow(userId);
    return Boolean(row && row.enabled && row.secret_encrypted);
  }

  async isLoginTwoFactorRequired(userId) {
    const rows = await this.dataSource.query(
      `SELECT config_value FROM platform_configs WHERE config_key = $1 LIMIT 1`,
      ["PLATFORM_LOGIN_2FA_ENABLED"],
    );
    if (String(rows[0]?.config_value || "").trim().toLowerCase() === "false") return false;
    return this.isEnabled(userId);
  }

  async isPaymentTwoFactorRequired() {
    const rows = await this.dataSource.query(
      `SELECT config_value FROM platform_configs WHERE config_key = $1 LIMIT 1`,
      ["PAYMENT_ACTION_2FA_ENABLED"],
    );
    return String(rows[0]?.config_value || "true").trim().toLowerCase() !== "false";
  }

  async getStatus(userId) {
    const row = await this.#getRow(userId);
    const recoveryCount = Array.isArray(row?.recovery_codes_hash)
      ? row.recovery_codes_hash.length
      : 0;
    return {
      enabled: Boolean(row?.enabled),
      verifiedAt: row?.verified_at || null,
      recoveryCodesRemaining: recoveryCount,
      updatedAt: row?.updated_at || null,
    };
  }

  async setup(userId, email) {
    const existing = await this.#getRow(userId);
    if (existing?.enabled) {
      throw new AppError(
        "Two-factor authentication is already enabled. Disable it with a valid code before reconfiguring.",
        409,
        "TWO_FACTOR_ALREADY_ENABLED",
      );
    }

    const secret = generateBase32Secret(20);
    const encrypted = this.encryption.encrypt(secret);

    await this.dataSource.query(
      `INSERT INTO admin_two_factor_auth (user_id, enabled, secret_encrypted, updated_at)
       VALUES ($1, false, $2, NOW())
       ON CONFLICT (user_id)
       DO UPDATE SET secret_encrypted = $2,
                     updated_at = NOW()
       WHERE admin_two_factor_auth.enabled = false`,
      [userId, encrypted],
    );

    const otpauthUri = buildOtpAuthUri({ secret, email });
    return {
      otpauthUri,
      manualEntryKey: secret,
    };
  }

  async verifyAndEnable(userId, code) {
    const row = await this.#getRow(userId);
    if (!row?.secret_encrypted) {
      throw new AppError(
        "Two-factor setup has not been started.",
        400,
        "TWO_FACTOR_NOT_INITIALIZED",
      );
    }

    const secret = this.encryption.decrypt(row.secret_encrypted);
    if (!verifyTotpCode(secret, code)) {
      await this.#audit(TWO_FACTOR_AUDIT_ACTIONS.VERIFICATION_FAILED, {
        userId,
        metadata: { phase: "setup" },
      });
      throw new AppError("Invalid 6-digit authenticator code.", 401, "INVALID_TWO_FACTOR_CODE");
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const hashes = recoveryCodes.map((c) => hashRecoveryCode(c));

    await this.dataSource.query(
      `UPDATE admin_two_factor_auth
       SET enabled = true, verified_at = NOW(), recovery_codes_hash = $2::jsonb, updated_at = NOW()
       WHERE user_id = $1`,
      [userId, JSON.stringify(hashes)],
    );

    await this.#audit(TWO_FACTOR_AUDIT_ACTIONS.ENABLED, { userId });
    return {
      enabled: true,
      recoveryCodes,
    };
  }

  async verifyCodeOrRecovery(userId, codeOrRecovery) {
    const row = await this.#getRow(userId);
    if (!row?.enabled || !row?.secret_encrypted) {
      throw new AppError("Two-factor authentication is not enabled.", 400, "TWO_FACTOR_NOT_ENABLED");
    }

    const secret = this.encryption.decrypt(row.secret_encrypted);
    if (verifyTotpCode(secret, codeOrRecovery)) {
      await this.dataSource.query(
        `UPDATE admin_two_factor_auth SET verified_at = NOW(), updated_at = NOW() WHERE user_id = $1`,
        [userId],
      );
      return { verified: true, method: "TOTP" };
    }

    // Check one-time hashed recovery codes
    const candidateHash = hashRecoveryCode(codeOrRecovery);
    const candidateBuf = Buffer.from(candidateHash, "hex");
    const hashes = Array.isArray(row.recovery_codes_hash) ? row.recovery_codes_hash : [];
    const matchIndex = hashes.findIndex((stored) => {
      if (!/^[a-f\d]{64}$/i.test(String(stored))) return false;
      const storedBuf = Buffer.from(stored, "hex");
      return storedBuf.length === candidateBuf.length && crypto.timingSafeEqual(storedBuf, candidateBuf);
    });

    if (matchIndex >= 0) {
      const remaining = hashes.filter((_, idx) => idx !== matchIndex);
      await this.dataSource.query(
        `UPDATE admin_two_factor_auth
         SET recovery_codes_hash = $2::jsonb, verified_at = NOW(), updated_at = NOW()
         WHERE user_id = $1`,
        [userId, JSON.stringify(remaining)],
      );
      await this.#audit(TWO_FACTOR_AUDIT_ACTIONS.RECOVERY_USED, {
        userId,
        metadata: { remainingCodes: remaining.length },
      });
      return { verified: true, method: "RECOVERY_CODE", remainingCodes: remaining.length };
    }

    await this.#audit(TWO_FACTOR_AUDIT_ACTIONS.VERIFICATION_FAILED, {
      userId,
      metadata: { phase: "challenge" },
    });
    throw new AppError("Invalid authentication or recovery code.", 401, "INVALID_TWO_FACTOR_CODE");
  }

  async regenerateRecoveryCodes(userId, code) {
    const row = await this.#getRow(userId);
    if (!row?.enabled || !row?.secret_encrypted) {
      throw new AppError("Two-factor authentication is not enabled.", 400, "TWO_FACTOR_NOT_ENABLED");
    }
    const secret = this.encryption.decrypt(row.secret_encrypted);
    if (!verifyTotpCode(secret, code)) {
      await this.#audit(TWO_FACTOR_AUDIT_ACTIONS.VERIFICATION_FAILED, {
        userId,
        metadata: { phase: "regenerate_recovery" },
      });
      throw new AppError("Invalid 6-digit authenticator code.", 401, "INVALID_TWO_FACTOR_CODE");
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const hashes = recoveryCodes.map((c) => hashRecoveryCode(c));
    await this.dataSource.query(
      `UPDATE admin_two_factor_auth SET recovery_codes_hash = $2::jsonb, updated_at = NOW() WHERE user_id = $1`,
      [userId, JSON.stringify(hashes)],
    );
    await this.#audit(TWO_FACTOR_AUDIT_ACTIONS.RECOVERY_REGENERATED, { userId });
    return { recoveryCodes };
  }

  async disable(userId, codeOrRecovery) {
    await this.verifyCodeOrRecovery(userId, codeOrRecovery);
    await this.dataSource.query(
      `UPDATE admin_two_factor_auth
       SET enabled = false, secret_encrypted = NULL, recovery_codes_hash = '[]'::jsonb, verified_at = NULL, updated_at = NOW()
       WHERE user_id = $1`,
      [userId],
    );
    await this.#audit(TWO_FACTOR_AUDIT_ACTIONS.DISABLED, { userId });
    return { enabled: false };
  }

  async getPolicyReadiness() {
    try {
      const admins = await this.dataSource.query(
        `SELECT u.id, COALESCE(t.enabled, false) AS two_factor_enabled
         FROM users u
         LEFT JOIN admin_two_factor_auth t ON t.user_id = u.id
         WHERE u.is_active = true AND u.platform_role = 'PLATFORM_ADMIN'`,
      );
      const totalAdmins = admins.length;
      const enabledCount = admins.filter((a) => a.two_factor_enabled === true).length;
      const allCompliant = totalAdmins > 0 && enabledCount === totalAdmins;
      return {
        infrastructureAvailable: true,
        totalPrivilegedAdmins: totalAdmins,
        adminsWithTwoFactor: enabledCount,
        compliant: allCompliant,
        status: allCompliant ? "PASS" : "BLOCKED",
      };
    } catch {
      return {
        infrastructureAvailable: false,
        totalPrivilegedAdmins: 0,
        adminsWithTwoFactor: 0,
        compliant: false,
        status: "BLOCKED",
      };
    }
  }
}
