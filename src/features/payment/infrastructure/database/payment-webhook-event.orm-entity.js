import { EntitySchema } from "typeorm";

export const PaymentWebhookEventOrmEntity = new EntitySchema({
  name: "PaymentWebhookEvent",
  tableName: "payment_webhook_events",
  columns: {
    id: {
      primary: true,
      type: "uuid",
      generated: "uuid",
    },
    provider: {
      type: "varchar",
      length: 40,
    },
    eventId: {
      type: "varchar",
      length: 180,
      name: "event_id",
    },
    eventType: {
      type: "varchar",
      length: 80,
      name: "event_type",
    },
    paymentId: {
      type: "varchar",
      length: 64,
      nullable: true,
      name: "payment_id",
    },
    signatureValid: {
      type: "boolean",
      default: true,
      name: "signature_valid",
    },
    processed: {
      type: "boolean",
      default: false,
    },
    processingStatus: {
      type: "varchar",
      length: 24,
      default: "RECEIVED",
      name: "processing_status",
    },
    processingAttempts: {
      type: "integer",
      default: 0,
      name: "processing_attempts",
    },
    lastError: {
      type: "text",
      nullable: true,
      name: "last_error",
    },
    processingResult: {
      type: "varchar",
      length: 64,
      nullable: true,
      name: "processing_result",
    },
    payload: {
      type: "jsonb",
      nullable: true,
    },
    errorMessage: {
      type: "text",
      nullable: true,
      name: "error_message",
    },
    receivedAt: {
      type: "timestamp",
      createDate: true,
      name: "received_at",
    },
    processedAt: {
      type: "timestamp",
      nullable: true,
      name: "processed_at",
    },
  },
});
