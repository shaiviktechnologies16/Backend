import { Table, TableForeignKey, TableIndex } from "typeorm";

export class CreateQuotationInvoices1730001700000 {
  name = "CreateQuotationInvoices1730001700000";

  async up(queryRunner) {
    await queryRunner.query("CREATE SEQUENCE IF NOT EXISTS invoice_number_seq");
    await queryRunner.createTable(
      new Table({
        name: "quotation_invoices",
        columns: [
          { name: "id", type: "uuid", isPrimary: true, default: "uuid_generate_v4()" },
          { name: "quotation_id", type: "uuid", isNullable: false, isUnique: true },
          { name: "invoice_number", type: "varchar", length: "50", isNullable: false, isUnique: true },
          { name: "invoice_date", type: "date", isNullable: false },
          { name: "milestone_label", type: "varchar", length: "255", isNullable: false },
          { name: "milestone_percentage", type: "numeric", precision: 7, scale: 2, isNullable: true },
          { name: "amount_due", type: "numeric", precision: 14, scale: 2, isNullable: false },
          { name: "currency", type: "varchar", length: "3", isNullable: false },
          { name: "recipient_phone", type: "varchar", length: "80", isNullable: true },
          { name: "status", type: "varchar", length: "30", default: "'ISSUED'", isNullable: false },
          { name: "pdf_path", type: "varchar", length: "500", isNullable: true },
          { name: "whatsapp_connection_id", type: "uuid", isNullable: true },
          { name: "whatsapp_message_id", type: "varchar", length: "255", isNullable: true },
          { name: "whatsapp_delivery_status", type: "varchar", length: "50", default: "'PENDING'", isNullable: false },
          { name: "whatsapp_delivery_error", type: "text", isNullable: true },
          { name: "created_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
          { name: "updated_at", type: "timestamp", default: "CURRENT_TIMESTAMP" },
        ],
        checks: [
          { name: "CHK_QUOTATION_INVOICES_STATUS", expression: "status IN ('ISSUED','VOID')" },
          { name: "CHK_QUOTATION_INVOICES_DELIVERY", expression: "whatsapp_delivery_status IN ('PENDING','SENT','FAILED')" },
          { name: "CHK_QUOTATION_INVOICES_AMOUNT", expression: "amount_due >= 0" },
        ],
        indices: [
          new TableIndex({ name: "IDX_QUOTATION_INVOICES_DELIVERY", columnNames: ["whatsapp_delivery_status", "created_at"] }),
        ],
      }),
      true,
    );
    await queryRunner.createForeignKey(
      "quotation_invoices",
      new TableForeignKey({
        name: "FK_QUOTATION_INVOICES_QUOTATION",
        columnNames: ["quotation_id"],
        referencedTableName: "quotations",
        referencedColumnNames: ["id"],
        onDelete: "CASCADE",
      }),
    );
  }

  async down(queryRunner) {
    await queryRunner.dropTable("quotation_invoices", true);
  }
}
