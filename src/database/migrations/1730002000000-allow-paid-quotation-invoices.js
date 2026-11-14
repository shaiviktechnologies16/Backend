export class AllowPaidQuotationInvoices1730002000000 {
  name = "AllowPaidQuotationInvoices1730002000000";

  async up(queryRunner) {
    await queryRunner.query(
      `ALTER TABLE quotation_invoices
       DROP CONSTRAINT IF EXISTS "CHK_QUOTATION_INVOICES_STATUS"`,
    );
    await queryRunner.query(
      `ALTER TABLE quotation_invoices
       ADD CONSTRAINT "CHK_QUOTATION_INVOICES_STATUS"
       CHECK (status IN ('ISSUED', 'PAID', 'VOID'))`,
    );
  }

  async down(queryRunner) {
    await queryRunner.query(
      `UPDATE quotation_invoices SET status = 'ISSUED' WHERE status = 'PAID'`,
    );
    await queryRunner.query(
      `ALTER TABLE quotation_invoices
       DROP CONSTRAINT IF EXISTS "CHK_QUOTATION_INVOICES_STATUS"`,
    );
    await queryRunner.query(
      `ALTER TABLE quotation_invoices
       ADD CONSTRAINT "CHK_QUOTATION_INVOICES_STATUS"
       CHECK (status IN ('ISSUED', 'VOID'))`,
    );
  }
}
