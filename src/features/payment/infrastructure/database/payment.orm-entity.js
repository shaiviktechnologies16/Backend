import { EntitySchema } from "typeorm";

export const PaymentOrmEntity = new EntitySchema({
  name: "Payment",
  tableName: "payments",
  columns: {
    id: {
      primary: true,
      type: "uuid",
      generated: "uuid",
    },
    paymentId: {
      type: "varchar",
      length: 64,
      unique: true,
      name: "payment_id",
    },
    merchantId: {
      type: "uuid",
      name: "merchant_id",
    },
    applicationId: {
      type: "uuid",
      name: "application_id",
    },
    environment: {
      type: "varchar",
      length: 16,
      default: "TEST",
    },
    referenceId: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "reference_id",
    },
    idempotencyKey: {
      type: "varchar",
      length: 128,
      nullable: true,
      name: "idempotency_key",
    },
    idempotencyPayloadHash: {
      type: "varchar",
      length: 64,
      nullable: true,
      name: "idempotency_payload_hash",
    },
    description: {
      type: "text",
      nullable: true,
    },
    amount: {
      type: "numeric",
      precision: 14,
      scale: 2,
    },
    amountPaise: {
      type: "bigint",
      nullable: true,
      name: "amount_paise",
    },
    currency: {
      type: "varchar",
      length: 8,
      default: "INR",
    },
    status: {
      type: "varchar",
      length: 32,
      default: "CREATED",
    },
    provider: {
      type: "varchar",
      length: 40,
    },
    selectedProvider: {
      type: "varchar",
      length: 40,
      nullable: true,
      name: "selected_provider",
    },
    providerOrderId: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "provider_order_id",
    },
    providerPaymentId: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "provider_payment_id",
    },
    providerReference: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "provider_reference",
    },
    paymentMethod: {
      type: "varchar",
      length: 40,
      nullable: true,
      name: "payment_method",
    },
    paymentChannel: {
      type: "varchar",
      length: 40,
      nullable: true,
      name: "payment_channel",
    },
    upiApp: {
      type: "varchar",
      length: 32,
      nullable: true,
      name: "upi_app",
    },
    customerName: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "customer_name",
    },
    customerEmail: {
      type: "varchar",
      length: 255,
      nullable: true,
      name: "customer_email",
    },
    customerPhone: {
      type: "varchar",
      length: 40,
      nullable: true,
      name: "customer_phone",
    },
    successUrl: {
      type: "text",
      nullable: true,
      name: "success_url",
    },
    failureUrl: {
      type: "text",
      nullable: true,
      name: "failure_url",
    },
    failureReason: {
      type: "text",
      nullable: true,
      name: "failure_reason",
    },
    refundedAmount: {
      type: "numeric",
      precision: 14,
      scale: 2,
      default: 0,
      name: "refunded_amount",
    },
    metadata: {
      type: "jsonb",
      nullable: true,
    },
    paidAt: {
      type: "timestamp",
      nullable: true,
      name: "paid_at",
    },
    expiresAt: {
      type: "timestamp",
      nullable: true,
      name: "expires_at",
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
