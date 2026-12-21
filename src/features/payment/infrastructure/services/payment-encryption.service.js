import { PlatformApiKeyEncryptionService } from "../../../platform/api-keys/infrastructure/security/platform-api-key-encryption.service.js";

/**
 * Reuses the repository's existing AES-256-GCM encryption service
 * to protect payment provider secrets and client webhook secrets at rest.
 */
export class PaymentEncryptionService {
  constructor(encryptionService = null) {
    this.delegate = encryptionService || new PlatformApiKeyEncryptionService();
  }

  encrypt(plainText) {
    if (!plainText) return null;
    return this.delegate.encrypt(String(plainText));
  }

  decrypt(cipherText) {
    if (!cipherText) return null;
    return this.delegate.decrypt(String(cipherText));
  }
}
