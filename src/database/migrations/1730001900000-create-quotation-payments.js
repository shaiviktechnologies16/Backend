import { Table, TableForeignKey, TableIndex } from "typeorm";

export class CreateQuotationPayments1730001900000 {
  name = "CreateQuotationPayments1730001900000";

  async up(queryRunner) {
    await queryRunner.query("CREATE SEQUENCE IF NOT EXISTS quotation_payment_receipt_seq");
    await queryRunner.createTable(
      new Table({
        name: "quotation_payments",
        columns: [
          { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
          { name: "quotation_id", type: "uuid", isNullable: false },
          { name: "receipt_number", type: "varchar", length: "50", isNullable: false, isUnique: true },
          { name: "milestone_label", type: "varchar", length: "255", isNullable: false },
          { name: "payment_date", type: "date", isNullable: false },
          { name: "payment_method", type: "varchar", length: "80", isNullable: false },
          { name: "reference_number", type: "varchar", length: "255", isNullable: true },
          { name: "amount", type: "numeric", precision: 14, scale: 2, isNullable: false },
          { name: "cumulative_paid", type: "numeric", precision: 14, scale: 2, isNullable: false },
          { name: "balance_due", type: "numeric", precision: 14, scale: 2, isNullable: false },
          { name: "currency", type: "varchar", length: "3", isNullable: false },
          { name: "recipient_phone", type: "varchar", length: "80", isNullable: true },
          { name: "pdf_path", type: "varchar", length: "500", isNullable: true },
          { name: "whatsapp_connection_id", type: "uuid", isNullable: true },
          { name: "whatsapp_message_id", type: "varchar", length: "255", isNullable: true },
          { name: "whatsapp_delivery_status", type: "varchar", length: "50", default: "'PENDING'", isNullable: false },
          { name: "whatsapp_delivery_error", type: "text", isNullable: true },
          { name: "recorded_by", type: "uuid", isNullable: true },
          { name: "created_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
          { name: "updated_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
        ],
        checks: [
          { name: "CHK_QUOTATION_PAYMENTS_AMOUNT", expression: "amount > 0" },
          { name: "CHK_QUOTATION_PAYMENTS_BALANCE", expression: "cumulative_paid >= amount AND balance_due >= 0" },
          { name: "CHK_QUOTATION_PAYMENTS_DELIVERY", expression: "whatsapp_delivery_status IN ('PENDING','SENT','FAILED')" },
        ],
        indices: [
          new TableIndex({ name: "IDX_QUOTATION_PAYMENTS_HISTORY", columnNames: ["quotation_id", "payment_date", "created_at"] }),
          new TableIndex({ name: "IDX_QUOTATION_PAYMENTS_DELIVERY", columnNames: ["whatsapp_delivery_status", "created_at"] }),
        ],
      }),
      true,
    );
    await queryRunner.createForeignKey(
      "quotation_payments",
      new TableForeignKey({
        name: "FK_QUOTATION_PAYMENTS_QUOTATION",
        columnNames: ["quotation_id"],
        referencedTableName: "quotations",
        referencedColumnNames: ["id"],
        onDelete: "CASCADE",
      }),
    );
  }

  async down(queryRunner) {
    await queryRunner.dropTable("quotation_payments", true);
    await queryRunner.query("DROP SEQUENCE IF EXISTS quotation_payment_receipt_seq");
  }
}
