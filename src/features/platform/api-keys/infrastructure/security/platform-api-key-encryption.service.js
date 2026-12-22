import crypto from "crypto";
import envConfig from "../../../../../config/env.config.js";

const ENCRYPTION_ALGORITHM_GCM = "aes-256-gcm";
const ENCRYPTION_ALGORITHM_CBC_LEGACY = "aes-256-cbc";
const INITIALIZATION_VECTOR_BYTE_LENGTH_GCM = 12;
const V2_PREFIX = "v2:";

function deriveKey(secretString) {
  return crypto.createHash("sha256").update(secretString).digest();
}

function decryptPayloadWithKey(payloadString, keyBuffer) {
  const parts = payloadString.split(":");

  if (parts.length === 3) {
    const [ivHex, authTagHex, encryptedHex] = parts;
    if (!ivHex || !authTagHex || !encryptedHex) {
      throw new Error("Invalid encrypted API key.");
    }
    const decipher = crypto.createDecipheriv(
      ENCRYPTION_ALGORITHM_GCM,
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

  if (parts.length === 2) {
    const [ivHex, encryptedHex] = parts;
    if (!ivHex || !encryptedHex) {
      throw new Error("Invalid encrypted API key.");
    }
    const decipher = crypto.createDecipheriv(
      ENCRYPTION_ALGORITHM_CBC_LEGACY,
      keyBuffer,
      Buffer.from(ivHex, "hex"),
    );
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encryptedHex, "hex")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  }

  throw new Error("Invalid encrypted API key.");
}

export class PlatformApiKeyEncryptionService {
  constructor({ primarySecret = null, legacySecret = null, writeVersion = null } = {}) {
    const v2Env = process.env.API_KEY_ENCRYPTION_SECRET_V2;
    const v1Env = process.env.API_KEY_ENCRYPTION_SECRET_V1;
    const resolvedPrimary = primarySecret ?? v2Env ?? envConfig.security.apiKeyEncryptionSecret;
    const resolvedLegacy =
      legacySecret ?? v1Env ?? (v2Env ? envConfig.security.apiKeyEncryptionSecret : null);

    if (!resolvedPrimary) {
      throw new Error("API_KEY_ENCRYPTION_SECRET is not configured.");
    }

    this.encryptionSecretBufferKey = deriveKey(resolvedPrimary);
    this.legacySecretBufferKey =
      resolvedLegacy && resolvedLegacy !== resolvedPrimary
        ? deriveKey(resolvedLegacy)
        : null;
    this.writeVersion = writeVersion || (v2Env || primarySecret ? "v2" : "v1");
  }

  isV2(value) {
    return typeof value === "string" && value.startsWith(V2_PREFIX);
  }

  encrypt(plainTextApiKeyString) {
    if (!plainTextApiKeyString || typeof plainTextApiKeyString !== "string") {
      throw new Error("INVALID_API_KEY_VALUE");
    }

    const randomInitializationVectorBuffer = crypto.randomBytes(
      INITIALIZATION_VECTOR_BYTE_LENGTH_GCM,
    );

    const gcmCipherInstance = crypto.createCipheriv(
      ENCRYPTION_ALGORITHM_GCM,
      this.encryptionSecretBufferKey,
      randomInitializationVectorBuffer,
    );

    const encryptedDataChunkBuffer = Buffer.concat([
      gcmCipherInstance.update(plainTextApiKeyString, "utf8"),
      gcmCipherInstance.final(),
    ]);

    const authenticationTagBuffer = gcmCipherInstance.getAuthTag();
    const core = `${randomInitializationVectorBuffer.toString("hex")}:${authenticationTagBuffer.toString("hex")}:${encryptedDataChunkBuffer.toString("hex")}`;
    return this.writeVersion === "v2" ? `${V2_PREFIX}${core}` : core;
  }

  decrypt(encryptedApiKeyPayloadString) {
    if (
      !encryptedApiKeyPayloadString ||
      typeof encryptedApiKeyPayloadString !== "string"
    ) {
      throw new Error("Invalid encrypted API key.");
    }

    if (this.isV2(encryptedApiKeyPayloadString)) {
      return decryptPayloadWithKey(
        encryptedApiKeyPayloadString.slice(V2_PREFIX.length),
        this.encryptionSecretBufferKey,
      );
    }

    try {
      return decryptPayloadWithKey(
        encryptedApiKeyPayloadString,
        this.encryptionSecretBufferKey,
      );
    } catch (primaryErr) {
      if (this.legacySecretBufferKey) {
        return decryptPayloadWithKey(
          encryptedApiKeyPayloadString,
          this.legacySecretBufferKey,
        );
      }
      throw primaryErr;
    }
  }
}
