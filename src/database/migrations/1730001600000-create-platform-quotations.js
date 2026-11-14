import { Table, TableForeignKey, TableIndex, TableUnique } from "typeorm";

export class CreatePlatformQuotations1730001600000 {
  name = "CreatePlatformQuotations1730001600000";

  async up(queryRunner) {
    await queryRunner.createTable(
      new Table({
        name: "quotation_clients",
        columns: [
          { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
          { name: "company_name", type: "varchar", length: "255", isNullable: false },
          { name: "contact_person", type: "varchar", length: "255", isNullable: true },
          { name: "email", type: "varchar", length: "255", isNullable: true },
          { name: "phone", type: "varchar", length: "80", isNullable: true },
          { name: "billing_address", type: "text", isNullable: true },
          { name: "gstin", type: "varchar", length: "30", isNullable: true },
          { name: "created_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
          { name: "updated_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
        ],
        uniques: [new TableUnique({ name: "UQ_QUOTATION_CLIENTS_EMAIL", columnNames: ["email"] })],
        indices: [new TableIndex({ name: "IDX_QUOTATION_CLIENTS_COMPANY", columnNames: ["company_name"] })],
      }),
      true,
    );

    await queryRunner.createTable(
      new Table({
        name: "quotations",
        columns: [
          { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
          { name: "quotation_number", type: "varchar", length: "40", isNullable: false, isUnique: true },
          { name: "status", type: "varchar", length: "20", default: "'DRAFT'", isNullable: false },
          { name: "quotation_date", type: "date", isNullable: false },
          { name: "valid_until", type: "date", isNullable: false },
          { name: "project_title", type: "varchar", length: "255", isNullable: false },
          { name: "project_description", type: "text", isNullable: true },
          { name: "project_category", type: "varchar", length: "100", isNullable: true },
          { name: "currency", type: "varchar", length: "3", default: "'INR'", isNullable: false },
          { name: "delivery_timeline", type: "varchar", length: "255", isNullable: true },
          { name: "company_details", type: "jsonb", default: "'{}'::jsonb", isNullable: false },
          { name: "client_id", type: "uuid", isNullable: true },
          { name: "client_snapshot", type: "jsonb", default: "'{}'::jsonb", isNullable: false },
          { name: "project_scope", type: "jsonb", default: "'{}'::jsonb", isNullable: false },
          { name: "discount_type", type: "varchar", length: "20", default: "'NONE'", isNullable: false },
          { name: "discount_value", type: "numeric", precision: 12, scale: 4, default: 0, isNullable: false },
          { name: "discount_label", type: "varchar", length: "160", isNullable: true },
          { name: "tax_rate", type: "numeric", precision: 7, scale: 4, default: 0, isNullable: false },
          { name: "subtotal", type: "numeric", precision: 14, scale: 2, default: 0, isNullable: false },
          { name: "discount_amount", type: "numeric", precision: 14, scale: 2, default: 0, isNullable: false },
          { name: "tax_amount", type: "numeric", precision: 14, scale: 2, default: 0, isNullable: false },
          { name: "total_amount", type: "numeric", precision: 14, scale: 2, default: 0, isNullable: false },
          { name: "created_by", type: "uuid", isNullable: true },
          { name: "updated_by", type: "uuid", isNullable: true },
          { name: "sent_at", type: "timestamp", isNullable: true },
          { name: "accepted_at", type: "timestamp", isNullable: true },
          { name: "rejected_at", type: "timestamp", isNullable: true },
          { name: "deleted_at", type: "timestamp", isNullable: true },
          { name: "deleted_by", type: "uuid", isNullable: true },
          { name: "created_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
          { name: "updated_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
        ],
        checks: [
          { name: "CHK_QUOTATIONS_STATUS", expression: "status IN ('DRAFT','SENT','ACCEPTED','REJECTED','EXPIRED')" },
          { name: "CHK_QUOTATIONS_DISCOUNT_TYPE", expression: "discount_type IN ('NONE','PERCENTAGE','FIXED')" },
          { name: "CHK_QUOTATIONS_NONNEGATIVE_TOTALS", expression: "subtotal >= 0 AND discount_amount >= 0 AND tax_amount >= 0 AND total_amount >= 0" },
        ],
        indices: [
          new TableIndex({ name: "IDX_QUOTATIONS_STATUS_DATE", columnNames: ["status", "quotation_date"] }),
          new TableIndex({ name: "IDX_QUOTATIONS_VALID_UNTIL", columnNames: ["valid_until"] }),
          new TableIndex({ name: "IDX_QUOTATIONS_CLIENT", columnNames: ["client_id"] }),
          new TableIndex({ name: "IDX_QUOTATIONS_CREATED", columnNames: ["created_at"] }),
        ],
      }),
      true,
    );

    await queryRunner.createForeignKey(
      "quotations",
      new TableForeignKey({
        name: "FK_QUOTATIONS_CLIENT",
        columnNames: ["client_id"],
        referencedTableName: "quotation_clients",
        referencedColumnNames: ["id"],
        onDelete: "SET NULL",
      }),
    );

    await queryRunner.createTable(
      new Table({
        name: "quotation_items",
        columns: [
          { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
          { name: "quotation_id", type: "uuid", isNullable: false },
          { name: "position", type: "integer", isNullable: false },
          { name: "service_name", type: "varchar", length: "255", isNullable: false },
          { name: "description", type: "text", isNullable: true },
          { name: "quantity", type: "numeric", precision: 12, scale: 3, isNullable: false },
          { name: "unit_price", type: "numeric", precision: 14, scale: 2, isNullable: false },
          { name: "amount", type: "numeric", precision: 14, scale: 2, isNullable: false },
        ],
        indices: [new TableIndex({ name: "IDX_QUOTATION_ITEMS_ORDER", columnNames: ["quotation_id", "position"] })],
      }),
      true,
    );
    await queryRunner.createForeignKey(
      "quotation_items",
      new TableForeignKey({
        name: "FK_QUOTATION_ITEMS_QUOTATION",
        columnNames: ["quotation_id"],
        referencedTableName: "quotations",
        referencedColumnNames: ["id"],
        onDelete: "CASCADE",
      }),
    );

    await queryRunner.createTable(
      new Table({
        name: "quotation_payment_milestones",
        columns: [
          { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
          { name: "quotation_id", type: "uuid", isNullable: false },
          { name: "position", type: "integer", isNullable: false },
          { name: "label", type: "varchar", length: "255", isNullable: false },
          { name: "payment_type", type: "varchar", length: "12", isNullable: false },
          { name: "percentage", type: "numeric", precision: 7, scale: 4, isNullable: true },
          { name: "amount", type: "numeric", precision: 14, scale: 2, isNullable: false },
        ],
        checks: [
          { name: "CHK_QUOTATION_MILESTONE_TYPE", expression: "payment_type IN ('PERCENTAGE','FIXED')" },
          { name: "CHK_QUOTATION_MILESTONE_AMOUNT", expression: "amount >= 0" },
        ],
        indices: [new TableIndex({ name: "IDX_QUOTATION_MILESTONES_ORDER", columnNames: ["quotation_id", "position"] })],
      }),
      true,
    );
    await queryRunner.createForeignKey(
      "quotation_payment_milestones",
      new TableForeignKey({
        name: "FK_QUOTATION_MILESTONES_QUOTATION",
        columnNames: ["quotation_id"],
        referencedTableName: "quotations",
        referencedColumnNames: ["id"],
        onDelete: "CASCADE",
      }),
    );

    await queryRunner.createTable(
      new Table({
        name: "quotation_status_history",
        columns: [
          { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
          { name: "quotation_id", type: "uuid", isNullable: false },
          { name: "from_status", type: "varchar", length: "20", isNullable: true },
          { name: "to_status", type: "varchar", length: "20", isNullable: false },
          { name: "changed_by", type: "uuid", isNullable: true },
          { name: "note", type: "varchar", length: "500", isNullable: true },
          { name: "created_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
        ],
        indices: [new TableIndex({ name: "IDX_QUOTATION_HISTORY_ORDER", columnNames: ["quotation_id", "created_at"] })],
      }),
      true,
    );
    await queryRunner.createForeignKey(
      "quotation_status_history",
      new TableForeignKey({
        name: "FK_QUOTATION_HISTORY_QUOTATION",
        columnNames: ["quotation_id"],
        referencedTableName: "quotations",
        referencedColumnNames: ["id"],
        onDelete: "CASCADE",
      }),
    );

    await queryRunner.createTable(
      new Table({
        name: "quotation_number_counters",
        columns: [
          { name: "year", type: "integer", isPrimary: true },
          { name: "last_number", type: "integer", isNullable: false, default: 0 },
        ],
      }),
      true,
    );

    await queryRunner.query(
      `INSERT INTO permissions (id, module, permission_key, description, created_at)
       VALUES (gen_random_uuid(), 'quotations', 'quotations.manage', 'Manage platform quotations', NOW())
       ON CONFLICT (permission_key) DO NOTHING`,
    );
  }

  async down(queryRunner) {
    await queryRunner.query("DELETE FROM permissions WHERE permission_key = 'quotations.manage'");
    await queryRunner.dropTable("quotation_number_counters", true);
    await queryRunner.dropTable("quotation_status_history", true);
    await queryRunner.dropTable("quotation_payment_milestones", true);
    await queryRunner.dropTable("quotation_items", true);
    await queryRunner.dropTable("quotations", true);
    await queryRunner.dropTable("quotation_clients", true);
  }
}
