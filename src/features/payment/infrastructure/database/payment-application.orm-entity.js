import { EntitySchema } from "typeorm";

export const PaymentApplicationOrmEntity = new EntitySchema({
  name: "PaymentApplication",
  tableName: "payment_applications",
  columns: {
    id: {
      primary: true,
      type: "uuid",
      generated: "uuid",
    },
    merchantId: {
      type: "uuid",
      name: "merchant_id",
    },
    name: {
      type: "varchar",
      length: 180,
    },
    environment: {
      type: "varchar",
      length: 16,
      default: "TEST",
    },
    apiKey: {
      type: "varchar",
      length: 120,
      unique: true,
      name: "api_key",
    },
    apiSecretHash: {
      type: "varchar",
      length: 128,
      name: "api_secret_hash",
    },
    webhookSecretEncrypted: {
      type: "text",
      nullable: true,
      name: "webhook_secret_encrypted",
    },
    clientWebhookUrl: {
      type: "text",
      nullable: true,
      name: "client_webhook_url",
    },
    allowedOrigins: {
      type: "jsonb",
      default: "[]",
      name: "allowed_origins",
    },
    defaultSuccessUrl: {
      type: "text",
      nullable: true,
      name: "default_success_url",
    },
    defaultFailureUrl: {
      type: "text",
      nullable: true,
      name: "default_failure_url",
    },
    enabledMethods: {
      type: "jsonb",
      default: '["UPI","CARD","NETBANKING"]',
      name: "enabled_methods",
    },
    routingMode: {
      type: "varchar",
      length: 20,
      default: "PRIORITY",
      name: "routing_mode",
    },
    fixedProvider: {
      type: "varchar",
      length: 40,
      nullable: true,
      name: "fixed_provider",
    },
    isActive: {
      type: "boolean",
      default: true,
      name: "is_active",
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
    lastUsedAt: {
      type: "timestamp",
      nullable: true,
      name: "last_used_at",
    },
    lastUsedIpHash: {
      type: "varchar",
      length: 64,
      nullable: true,
      name: "last_used_ip_hash",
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
    minPaymentAmount: {
      type: "numeric",
      precision: 14,
      scale: 2,
      default: 1,
      name: "min_payment_amount",
    },
    maxPaymentAmount: {
      type: "numeric",
      precision: 14,
      scale: 2,
      default: 100000,
      name: "max_payment_amount",
    },
    maxRefundAmount: {
      type: "numeric",
      precision: 14,
      scale: 2,
      default: 100000,
      name: "max_refund_amount",
    },
    maxDailyPaymentVolume: {
      type: "numeric",
      precision: 14,
      scale: 2,
      default: 1000000,
      name: "max_daily_payment_volume",
    },
    maxDailyRefundVolume: {
      type: "numeric",
      precision: 14,
      scale: 2,
      default: 500000,
      name: "max_daily_refund_volume",
    },
    refundApprovalRequiredAbove: {
      type: "numeric",
      precision: 14,
      scale: 2,
      nullable: true,
      name: "refund_approval_required_above",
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
