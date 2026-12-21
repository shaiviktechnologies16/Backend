export class UpgradeShaivikPaymentsUpiFirst1730004800000 {
  name = "UpgradeShaivikPaymentsUpiFirst1730004800000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE payments
        ADD COLUMN IF NOT EXISTS payment_channel varchar(40) NULL,
        ADD COLUMN IF NOT EXISTS provider_reference varchar(160) NULL,
        ADD COLUMN IF NOT EXISTS amount_paise bigint NULL;

      UPDATE payments
      SET amount_paise = ROUND(amount * 100)::bigint
      WHERE amount_paise IS NULL AND amount IS NOT NULL;

      UPDATE payments
      SET payment_channel = CASE
        WHEN upi_app = 'OTHER' THEN 'OTHER_UPI'
        WHEN upi_app IN ('GPAY','PHONEPE','PAYTM','BHIM') THEN upi_app
        ELSE payment_channel
      END
      WHERE payment_channel IS NULL AND upi_app IS NOT NULL;

      ALTER TABLE payment_provider_configs
        ADD COLUMN IF NOT EXISTS upi_intent_enabled boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS dynamic_qr_enabled boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS refunds_enabled boolean NOT NULL DEFAULT true;

      CREATE INDEX IF NOT EXISTS idx_payments_method_channel
        ON payments(payment_method, payment_channel);

      CREATE INDEX IF NOT EXISTS idx_payments_provider_reference
        ON payments(provider_reference);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_payments_provider_reference;
      DROP INDEX IF EXISTS idx_payments_method_channel;
      ALTER TABLE payment_provider_configs
        DROP COLUMN IF EXISTS refunds_enabled,
        DROP COLUMN IF EXISTS dynamic_qr_enabled,
        DROP COLUMN IF EXISTS upi_intent_enabled;
      ALTER TABLE payments
        DROP COLUMN IF EXISTS amount_paise,
        DROP COLUMN IF EXISTS provider_reference,
        DROP COLUMN IF EXISTS payment_channel;
    `);
  }
}
