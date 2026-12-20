import { Table, TableForeignKey, TableIndex } from "typeorm";

export class CreateOrganizationBackups1730003400000 {
  name = "CreateOrganizationBackups1730003400000";

  async up(queryRunner) {
    await queryRunner.createTable(new Table({
      name: "organization_backup_schedules",
      columns: [
        { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
        { name: "organization_id", type: "uuid", isUnique: true },
        { name: "enabled", type: "boolean", default: false },
        { name: "next_run_at", type: "timestamptz", isNullable: true },
        { name: "created_at", type: "timestamptz", default: "now()" },
        { name: "updated_at", type: "timestamptz", default: "now()" },
      ],
      foreignKeys: [new TableForeignKey({
        columnNames: ["organization_id"],
        referencedTableName: "organizations",
        referencedColumnNames: ["id"],
        onDelete: "CASCADE",
      })],
    }), true);

    await queryRunner.createTable(new Table({
      name: "organization_backups",
      columns: [
        { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
        { name: "organization_id", type: "uuid" },
        { name: "period", type: "varchar", length: "7" },
        { name: "status", type: "varchar", length: "20" },
        { name: "file_name", type: "varchar", length: "255", isNullable: true },
        { name: "compressed_data", type: "bytea", isNullable: true },
        { name: "checksum", type: "varchar", length: "64", isNullable: true },
        { name: "size_bytes", type: "bigint", isNullable: true },
        { name: "error_message", type: "text", isNullable: true },
        { name: "created_at", type: "timestamptz", default: "now()" },
        { name: "completed_at", type: "timestamptz", isNullable: true },
      ],
      foreignKeys: [new TableForeignKey({
        columnNames: ["organization_id"],
        referencedTableName: "organizations",
        referencedColumnNames: ["id"],
        onDelete: "CASCADE",
      })],
      indices: [new TableIndex({
        name: "UQ_ORGANIZATION_BACKUP_PERIOD",
        columnNames: ["organization_id", "period"],
        isUnique: true,
      })],
    }), true);
  }

  async down(queryRunner) {
    await queryRunner.dropTable("organization_backups", true);
    await queryRunner.dropTable("organization_backup_schedules", true);
  }
}
