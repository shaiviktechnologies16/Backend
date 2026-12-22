import crypto from "node:crypto";
import { envConfig } from "../../../../../config/index.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const V2_PREFIX = "v2:";

function parseHexKey(hexKey, label) {
  if (!hexKey) {
    throw new Error(`${label} is not configured.`);
  }
  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error(`${label} must be a 32-byte hexadecimal key.`);
  }
  return Buffer.from(hexKey, "hex");
}

function decryptGcmWithKey(payload, keyBuffer) {
  const [ivHex, authTagHex, encryptedHex] = payload.split(":");
  if (!ivHex || !authTagHex || !encryptedHex) {
    throw new Error("Invalid encrypted API key format.");
  }
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    keyBuffer,
    Buffer.from(ivHex, "hex"),
  );
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export class ApiKeyEncryptionService {
  constructor({ primaryKey = null, legacyKey = null, writeVersion = null } = {}) {
    const v2Env = process.env.AGENT_TOOL_ENCRYPTION_KEY_V2;
    const v1Env = process.env.AGENT_TOOL_ENCRYPTION_KEY_V1;
    const resolvedPrimary = primaryKey ?? v2Env ?? envConfig.security.agentToolEncryptionKey;
    const resolvedLegacy = legacyKey ?? v1Env ?? (v2Env ? envConfig.security.agentToolEncryptionKey : null);

    this.key = parseHexKey(resolvedPrimary, "AGENT_TOOL_ENCRYPTION_KEY");
    this.legacyKey =
      resolvedLegacy && resolvedLegacy !== resolvedPrimary
        ? parseHexKey(resolvedLegacy, "AGENT_TOOL_ENCRYPTION_KEY_V1")
        : null;
    this.writeVersion = writeVersion || (v2Env || primaryKey ? "v2" : "v1");
  }

  isV2(value) {
    return typeof value === "string" && value.startsWith(V2_PREFIX);
  }

  encrypt(value) {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, this.key, iv);
    const encrypted = Buffer.concat([
      cipher.update(value, "utf8"),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    const core = [
      iv.toString("hex"),
      authTag.toString("hex"),
      encrypted.toString("hex"),
    ].join(":");
    return this.writeVersion === "v2" ? `${V2_PREFIX}${core}` : core;
  }

  decrypt(value) {
    if (!value || typeof value !== "string") {
      throw new Error("Invalid encrypted API key format.");
    }
    if (this.isV2(value)) {
      return decryptGcmWithKey(value.slice(V2_PREFIX.length), this.key);
    }
    try {
      return decryptGcmWithKey(value, this.key);
    } catch (primaryErr) {
      if (this.legacyKey) {
        return decryptGcmWithKey(value, this.legacyKey);
      }
      throw primaryErr;
    }
  }
}
