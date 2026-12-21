export class CreateShaivikPaymentEntitlementApplications1730005300000 {
  name = "CreateShaivikPaymentEntitlementApplications1730005300000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS shaivik_payment_entitlement_applications (
        payment_id UUID PRIMARY KEY
          REFERENCES payments(id) ON DELETE CASCADE,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(
      "DROP TABLE IF EXISTS shaivik_payment_entitlement_applications",
    );
  }
}
