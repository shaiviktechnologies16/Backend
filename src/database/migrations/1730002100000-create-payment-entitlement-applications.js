export class CreatePaymentEntitlementApplications1730002100000 {
  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE payment_entitlement_applications (
        payment_order_id UUID PRIMARY KEY
          REFERENCES payment_orders(id) ON DELETE CASCADE,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(
      "DROP TABLE IF EXISTS payment_entitlement_applications",
    );
  }
}
