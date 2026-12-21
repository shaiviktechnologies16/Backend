import { AppError } from "../../../../common/errors/AppError.js";
import {
  hasRequiredCredentials,
  normalizeProviderName,
} from "../../infrastructure/providers/payment-provider.factory.js";

/**
 * Error codes guaranteed to have occurred BEFORE a usable provider order/payment
 * was created. Only these errors are safe to fall back to the next priority provider.
 * PROVIDER_TIMEOUT and post-INITIATED errors MUST NEVER fall back automatically.
 */
export const SAFE_PRE_INITIATION_FALLBACK_CODES = new Set([
  "PROVIDER_CREDENTIALS_MISSING",
  "PROVIDER_AUTH_FAILED",
  "PROVIDER_UNAVAILABLE",
  "PROVIDER_NOT_IMPLEMENTED",
  "UNSUPPORTED_PROVIDER",
]);

export function isSafePreInitiationError(err) {
  if (!err) return false;
  if (SAFE_PRE_INITIATION_FALLBACK_CODES.has(err.errorCode)) return true;
  // Network DNS/connection refusal before sending body is safe only if explicitly marked;
  // ambiguous timeouts stay locked to prevent duplicate charges.
  return false;
}

export class UpiProviderRouter {
  constructor({ repository, providerFactory, encryptionService }) {
    this.repo = repository;
    this.providerFactory = providerFactory;
    this.encryption = encryptionService;
  }

  decryptCredentials(cfg) {
    let extra = {};
    if (cfg?.configEncrypted) {
      try {
        extra = JSON.parse(this.encryption.decrypt(cfg.configEncrypted) || "{}");
      } catch {
        extra = {};
      }
    }
    const keyId = cfg?.keyIdEncrypted
      ? this.encryption.decrypt(cfg.keyIdEncrypted)
      : cfg?.provider === "RAZORPAY"
        ? process.env.RAZORPAY_KEY_ID || ""
        : "";
    const keySecret = cfg?.keySecretEncrypted
      ? this.encryption.decrypt(cfg.keySecretEncrypted)
      : cfg?.provider === "RAZORPAY"
        ? process.env.RAZORPAY_KEY_SECRET || ""
        : "";
    const webhookSecret = cfg?.webhookSecretEncrypted
      ? this.encryption.decrypt(cfg.webhookSecretEncrypted)
      : cfg?.provider === "RAZORPAY"
        ? process.env.RAZORPAY_WEBHOOK_SECRET || ""
        : "";

    return {
      ...extra,
      keyId,
      keySecret,
      webhookSecret,
      clientId: extra.clientId || keyId,
      clientSecret: extra.clientSecret || keySecret,
      mid: extra.mid || keyId,
      merchantKey: extra.merchantKey || keySecret,
      webhookPassword: extra.webhookPassword || webhookSecret,
    };
  }

  isConfigUsable(cfg) {
    if (!cfg || !cfg.isActive) return false;
    if (String(cfg.healthStatus || "").toUpperCase() === "CONFIGURATION_ERROR") return false;
    if (String(cfg.healthStatus || "").toUpperCase() === "DISABLED") return false;
    const creds = this.decryptCredentials(cfg);
    return hasRequiredCredentials(cfg.provider, creds);
  }

  async getCandidateConfigs(application) {
    const all = await this.repo.listProviderConfigs({ applicationId: application.id });
    const appEnv = String(application.environment || "TEST").toUpperCase();
    const envMatched = all.filter(
      (c) => String(c.environment || "TEST").toUpperCase() === appEnv,
    );
    const routingMode = String(application.routingMode || "PRIORITY").toUpperCase();

    if (routingMode === "FIXED" && application.fixedProvider) {
      const target = normalizeProviderName(application.fixedProvider);
      const match = envMatched.filter(
        (c) => normalizeProviderName(c.provider) === target && this.isConfigUsable(c),
      );
      return match;
    }

    // PRIORITY mode (future SMART mode will slot in here)
    return envMatched
      .filter((c) => this.isConfigUsable(c))
      .sort((a, b) => {
        const pDiff = Number(a.priority ?? 99) - Number(b.priority ?? 99);
        if (pDiff !== 0) return pDiff;
        return Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary));
      });
  }

  async selectProviderAdapter(application) {
    const candidates = await this.getCandidateConfigs(application);
    if (!candidates.length) {
      throw new AppError(
        "No active, properly configured payment provider is available for this application.",
        400,
        "PROVIDER_DISABLED",
      );
    }
    const chosen = candidates[0];
    return {
      config: chosen,
      adapter: this.createAdapterFromConfig(chosen),
      candidates,
    };
  }

  createAdapterFromConfig(cfg) {
    const credentials = this.decryptCredentials(cfg);
    return this.providerFactory.create({
      provider: cfg.provider,
      credentials,
      environment: cfg.environment || "TEST",
    });
  }

  /**
   * Resolves the EXACT provider locked to an existing payment (for refunds, status checks,
   * reconciliation, and active UPI intent calls). Never switches providers.
   */
  async resolveLockedProvider(payment) {
    const targetProvider = normalizeProviderName(payment.selectedProvider || payment.provider);
    const cfg = await this.repo.findProviderConfig({
      applicationId: payment.applicationId,
      provider: targetProvider,
    });
    if (!cfg) {
      if (payment.selectedProvider) {
        throw new AppError(
          `Locked provider ${targetProvider} is not configured for this application.`,
          400,
          "PROVIDER_DISABLED",
        );
      }
      const primary = await this.repo.findPrimaryProviderConfig(payment.applicationId);
      if (!primary) {
        throw new AppError(
          `Provider ${targetProvider} is not configured for this application.`,
          400,
          "PROVIDER_DISABLED",
        );
      }
      return { config: primary, adapter: this.createAdapterFromConfig(primary) };
    }
    return { config: cfg, adapter: this.createAdapterFromConfig(cfg) };
  }
}
