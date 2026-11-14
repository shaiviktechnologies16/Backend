export class AddQuotationInvoiceRecipientPhone1730001800000 {
  name = "AddQuotationInvoiceRecipientPhone1730001800000";

  async up(queryRunner) {
    await queryRunner.query(
      "ALTER TABLE quotation_invoices ADD COLUMN IF NOT EXISTS recipient_phone varchar(80)",
    );
  }

  async down(queryRunner) {
    await queryRunner.query(
      "ALTER TABLE quotation_invoices DROP COLUMN IF EXISTS recipient_phone",
    );
  }
}
