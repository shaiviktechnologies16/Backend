import { EntitySchema } from "typeorm";

export const PaymentTransactionOrmEntity = new EntitySchema({
  name: "PaymentTransaction",
  tableName: "payment_transactions",
  columns: {
    id: {
      primary: true,
      type: "uuid",
      generated: "uuid",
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
    eventType: {
      type: "varchar",
      length: 64,
      name: "event_type",
    },
    status: {
      type: "varchar",
      length: 32,
    },
    method: {
      type: "varchar",
      length: 40,
      nullable: true,
    },
    upiApp: {
      type: "varchar",
      length: 32,
      nullable: true,
      name: "upi_app",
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
    failureReason: {
      type: "text",
      nullable: true,
      name: "failure_reason",
    },
    rawPayload: {
      type: "jsonb",
      nullable: true,
      name: "raw_payload",
    },
    createdAt: {
      type: "timestamp",
      createDate: true,
      name: "created_at",
    },
  },
});
