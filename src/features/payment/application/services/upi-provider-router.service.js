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
    const appEnv = String(application?.environment || "").trim().toUpperCase();
    if (!["TEST", "LIVE"].includes(appEnv)) {
      throw new AppError(
        "Payment application environment is not configured.",
        400,
        "PAYMENT_ENVIRONMENT_NOT_CONFIGURED",
      );
    }

    const all = await this.repo.listProviderConfigs({ applicationId: application.id });
    const envMatched = all.filter(
      (c) => String(c.environment || "").trim().toUpperCase() === appEnv,
    );
    const routingMode = String(application.routingMode || "PRIORITY").toUpperCase();

    if (routingMode === "FIXED" && application.fixedProvider) {
      const target = normalizeProviderName(application.fixedProvider);
      return envMatched.filter(
        (c) => normalizeProviderName(c.provider) === target && this.isConfigUsable(c),
      );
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
    if (String(chosen.environment || "").toUpperCase() !== String(application.environment || "").toUpperCase()) {
      throw new AppError(
        "Selected provider configuration does not match the application environment.",
        409,
        "PROVIDER_ENVIRONMENT_MISMATCH",
      );
    }
    return {
      config: chosen,
      adapter: this.createAdapterFromConfig(chosen),
      candidates,
    };
  }

  createAdapterFromConfig(cfg) {
    const env = String(cfg?.environment || "").trim().toUpperCase();
    if (!["TEST", "LIVE"].includes(env)) {
      throw new AppError(
        "Provider configuration environment is not configured.",
        400,
        "PAYMENT_ENVIRONMENT_NOT_CONFIGURED",
      );
    }
    const credentials = this.decryptCredentials(cfg);
    return this.providerFactory.create({
      provider: cfg.provider,
      credentials,
      environment: env,
    });
  }

  /**
   * Resolves the EXACT provider AND environment locked to an existing payment
   * (for refunds, status checks, reconciliation, and active UPI intent calls).
   * Never switches providers or crosses TEST/LIVE boundaries.
   */
  async resolveLockedProvider(payment) {
    const expectedEnv = String(payment?.environment || "").trim().toUpperCase();
    if (!["TEST", "LIVE"].includes(expectedEnv)) {
      throw new AppError(
        "Payment environment is not configured.",
        400,
        "PAYMENT_ENVIRONMENT_NOT_CONFIGURED",
      );
    }

    const targetProvider = normalizeProviderName(payment.selectedProvider || payment.provider);
    const cfg = await this.repo.findProviderConfig({
      applicationId: payment.applicationId,
      provider: targetProvider,
      environment: expectedEnv,
    });

    if (!cfg) {
      if (payment.selectedProvider) {
        throw new AppError(
          `Locked provider ${targetProvider} (${expectedEnv}) is not configured for this application.`,
          400,
          "PROVIDER_DISABLED",
        );
      }
      const primary = await this.repo.findPrimaryProviderConfig(payment.applicationId);
      if (!primary || String(primary.environment || "").toUpperCase() !== expectedEnv) {
        throw new AppError(
          `Provider ${targetProvider} (${expectedEnv}) is not configured for this application.`,
          400,
          "PROVIDER_DISABLED",
        );
      }
      return { config: primary, adapter: this.createAdapterFromConfig(primary) };
    }

    if (String(cfg.environment || "").trim().toUpperCase() !== expectedEnv) {
      throw new AppError(
        "Provider configuration environment does not match the payment environment.",
        409,
        "PROVIDER_ENVIRONMENT_MISMATCH",
      );
    }

    return { config: cfg, adapter: this.createAdapterFromConfig(cfg) };
  }
}
