import { EntitySchema } from "typeorm";

export const PaymentProviderConfigOrmEntity = new EntitySchema({
  name: "PaymentProviderConfig",
  tableName: "payment_provider_configs",
  columns: {
    id: {
      primary: true,
      type: "uuid",
      generated: "uuid",
    },
    applicationId: {
      type: "uuid",
      name: "application_id",
    },
    provider: {
      type: "varchar",
      length: 40,
    },
    environment: {
      type: "varchar",
      length: 16,
      default: "TEST",
    },
    keyIdEncrypted: {
      type: "text",
      nullable: true,
      name: "key_id_encrypted",
    },
    keySecretEncrypted: {
      type: "text",
      nullable: true,
      name: "key_secret_encrypted",
    },
    webhookSecretEncrypted: {
      type: "text",
      nullable: true,
      name: "webhook_secret_encrypted",
    },
    keyIdMasked: {
      type: "varchar",
      length: 60,
      nullable: true,
      name: "key_id_masked",
    },
    webhookConnected: {
      type: "boolean",
      default: false,
      name: "webhook_connected",
    },
    upiIntentEnabled: {
      type: "boolean",
      default: true,
      name: "upi_intent_enabled",
    },
    dynamicQrEnabled: {
      type: "boolean",
      default: true,
      name: "dynamic_qr_enabled",
    },
    refundsEnabled: {
      type: "boolean",
      default: true,
      name: "refunds_enabled",
    },
    enabledMethods: {
      type: "jsonb",
      default: '["UPI","CARD","NETBANKING"]',
      name: "enabled_methods",
    },
    isActive: {
      type: "boolean",
      default: true,
      name: "is_active",
    },
    isPrimary: {
      type: "boolean",
      default: true,
      name: "is_primary",
    },
    priority: {
      type: "integer",
      default: 1,
    },
    healthStatus: {
      type: "varchar",
      length: 32,
      default: "CONFIGURED",
      name: "health_status",
    },
    capabilities: {
      type: "jsonb",
      default: '{"upiIntent":true,"dynamicQr":true,"refunds":true,"partialRefunds":true,"webhooks":true}',
    },
    configEncrypted: {
      type: "text",
      nullable: true,
      name: "config_encrypted",
    },
    lastLatencyMs: {
      type: "integer",
      nullable: true,
      name: "last_latency_ms",
    },
    lastHealthCheckAt: {
      type: "timestamp",
      nullable: true,
      name: "last_health_check_at",
    },
    certificationStatus: {
      type: "varchar",
      length: 32,
      default: "NOT_CONFIGURED",
      name: "certification_status",
    },
    dynamicQrAvailable: {
      type: "boolean",
      default: false,
      name: "dynamic_qr_available",
    },
    secretVersion: {
      type: "integer",
      default: 1,
      name: "secret_version",
    },
    rotatedAt: {
      type: "timestamp",
      nullable: true,
      name: "rotated_at",
    },
    previousWebhookSecretEncrypted: {
      type: "text",
      nullable: true,
      name: "previous_webhook_secret_encrypted",
    },
    previousWebhookSecretExpiresAt: {
      type: "timestamp",
      nullable: true,
      name: "previous_webhook_secret_expires_at",
    },
    metadata: {
      type: "jsonb",
      nullable: true,
    },
    createdAt: {
      type: "timestamp",
      createDate: true,
      name: "created_at",
    },
    updatedAt: {
      type: "timestamp",
      updateDate: true,
      name: "updated_at",
    },
  },
});
