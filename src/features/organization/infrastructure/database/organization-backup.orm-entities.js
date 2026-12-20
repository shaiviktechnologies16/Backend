import { EntitySchema } from "typeorm";

export const OrganizationBackupScheduleOrmEntity = new EntitySchema({
  name: "OrganizationBackupSchedule",
  tableName: "organization_backup_schedules",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    organizationId: { name: "organization_id", type: "uuid", unique: true },
    enabled: { type: "boolean", default: false },
    nextRunAt: { name: "next_run_at", type: "timestamp with time zone", nullable: true },
    createdAt: { name: "created_at", type: "timestamp with time zone", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp with time zone", updateDate: true },
  },
});

export const OrganizationBackupOrmEntity = new EntitySchema({
  name: "OrganizationBackup",
  tableName: "organization_backups",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    organizationId: { name: "organization_id", type: "uuid" },
    period: { type: "varchar", length: 7 },
    status: { type: "varchar", length: 20 },
    fileName: { name: "file_name", type: "varchar", length: 255, nullable: true },
    compressedData: { name: "compressed_data", type: "bytea", nullable: true, select: false },
    checksum: { type: "varchar", length: 64, nullable: true },
    sizeBytes: { name: "size_bytes", type: "bigint", nullable: true },
    errorMessage: { name: "error_message", type: "text", nullable: true },
    createdAt: { name: "created_at", type: "timestamp with time zone", createDate: true },
    completedAt: { name: "completed_at", type: "timestamp with time zone", nullable: true },
  },
  uniques: [{ name: "UQ_ORGANIZATION_BACKUP_PERIOD", columns: ["organizationId", "period"] }],
});
