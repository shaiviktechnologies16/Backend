import { EntitySchema } from "typeorm";

export const PaymentAttemptOrmEntity = new EntitySchema({
  name: "PaymentAttempt",
  tableName: "payment_attempts",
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
    provider: {
      type: "varchar",
      length: 40,
    },
    attemptNumber: {
      type: "integer",
      name: "attempt_number",
    },
    status: {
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
    providerReference: {
      type: "varchar",
      length: 160,
      nullable: true,
      name: "provider_reference",
    },
    responseTimeMs: {
      type: "integer",
      nullable: true,
      name: "response_time_ms",
    },
    failureCode: {
      type: "varchar",
      length: 80,
      nullable: true,
      name: "failure_code",
    },
    failureReason: {
      type: "text",
      nullable: true,
      name: "failure_reason",
    },
    startedAt: {
      type: "timestamp",
      createDate: true,
      name: "started_at",
    },
    completedAt: {
      type: "timestamp",
      nullable: true,
      name: "completed_at",
    },
  },
});
