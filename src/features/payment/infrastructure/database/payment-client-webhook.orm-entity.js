import { EntitySchema } from "typeorm";

export const PaymentClientWebhookOrmEntity = new EntitySchema({
  name: "PaymentClientWebhook",
  tableName: "payment_client_webhooks",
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
    targetUrl: {
      type: "text",
      name: "target_url",
    },
    eventName: {
      type: "varchar",
      length: 80,
      name: "event_name",
    },
    payload: {
      type: "jsonb",
    },
    status: {
      type: "varchar",
      length: 24,
      default: "PENDING",
    },
    attempts: {
      type: "integer",
      default: 0,
    },
    maxAttempts: {
      type: "integer",
      default: 5,
      name: "max_attempts",
    },
    lastResponseCode: {
      type: "integer",
      nullable: true,
      name: "last_response_code",
    },
    lastError: {
      type: "text",
      nullable: true,
      name: "last_error",
    },
    lastAttemptAt: {
      type: "timestamp",
      nullable: true,
      name: "last_attempt_at",
    },
    nextRetryAt: {
      type: "timestamp",
      nullable: true,
      name: "next_retry_at",
    },
    deliveredAt: {
      type: "timestamp",
      nullable: true,
      name: "delivered_at",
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
