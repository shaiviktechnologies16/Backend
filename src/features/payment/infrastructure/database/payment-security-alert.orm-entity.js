import { EntitySchema } from "typeorm";

export const PaymentSecurityAlertOrmEntity = new EntitySchema({
  name: "PaymentSecurityAlert",
  tableName: "payment_security_alerts",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    severity: { type: "varchar", length: 16, default: "high" },
    alertType: { name: "alert_type", type: "varchar", length: 64 },
    provider: { type: "varchar", length: 40, nullable: true },
    applicationId: { name: "application_id", type: "uuid", nullable: true },
    paymentId: { name: "payment_id", type: "varchar", length: 64, nullable: true },
    status: { type: "varchar", length: 24, default: "OPEN" },
    metadata: { type: "jsonb", nullable: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    resolvedAt: { name: "resolved_at", type: "timestamp", nullable: true },
  },
});
