import { EntitySchema } from "typeorm";

export const PaymentRefundOrmEntity = new EntitySchema({
  name: "PaymentRefund",
  tableName: "payment_refunds",
  columns: {
    id: {
      primary: true,
      type: "uuid",
      generated: "uuid",
    },
    refundId: {
      type: "varchar",
      length: 64,
      unique: true,
      name: "refund_id",
    },
    paymentUuid: {
      type: "uuid",
      name: "payment_uuid",
    },
    paymentId: {
      type: "varchar",
      length: 64,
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
    provider: {
      type: "varchar",
      length: 40,
    },
    providerRefundId: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "provider_refund_id",
    },
    amount: {
      type: "numeric",
      precision: 14,
      scale: 2,
    },
    currency: {
      type: "varchar",
      length: 8,
      default: "INR",
    },
    status: {
      type: "varchar",
      length: 32,
      default: "PROCESSING",
    },
    reason: {
      type: "text",
      nullable: true,
    },
    requestedBy: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "requested_by",
    },
    idempotencyKey: {
      type: "varchar",
      length: 120,
      nullable: true,
      name: "idempotency_key",
    },
    rawResponse: {
      type: "jsonb",
      nullable: true,
      name: "raw_response",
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
