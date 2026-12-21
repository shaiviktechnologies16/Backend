import { EntitySchema } from "typeorm";

export const PaymentAuditLogOrmEntity = new EntitySchema({
  name: "PaymentAuditLog",
  tableName: "payment_audit_logs",
  columns: {
    id: {
      type: "uuid",
      primary: true,
      generated: "uuid",
    },
    actorUserId: {
      name: "actor_user_id",
      type: "varchar",
      length: 120,
      nullable: true,
    },
    merchantId: {
      name: "merchant_id",
      type: "uuid",
      nullable: true,
    },
    applicationId: {
      name: "application_id",
      type: "uuid",
      nullable: true,
    },
    paymentId: {
      name: "payment_id",
      type: "varchar",
      length: 64,
      nullable: true,
    },
    action: {
      type: "varchar",
      length: 80,
    },
    requestId: {
      name: "request_id",
      type: "varchar",
      length: 120,
      nullable: true,
    },
    metadata: {
      type: "jsonb",
      nullable: true,
    },
    createdAt: {
      name: "created_at",
      type: "timestamp",
      createDate: true,
    },
  },
});
