export class HardenShaivikPaymentsColumns1730004700000 {
  name = "HardenShaivikPaymentsColumns1730004700000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE payment_merchants
        ADD COLUMN IF NOT EXISTS display_name varchar(180) NULL;

      ALTER TABLE payment_client_webhooks
        ADD COLUMN IF NOT EXISTS last_attempt_at timestamp NULL;

      ALTER TABLE payment_refunds
        ADD COLUMN IF NOT EXISTS idempotency_key varchar(120) NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_refunds_idempotency
        ON payment_refunds(payment_id, idempotency_key)
        WHERE idempotency_key IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_payment_refunds_provider_refund_id
        ON payment_refunds(provider_refund_id);

      CREATE INDEX IF NOT EXISTS idx_payments_environment_created_at
        ON payments(environment, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_payment_client_webhooks_due_retry
        ON payment_client_webhooks(next_retry_at)
        WHERE status = 'FAILED' AND attempts < max_attempts AND next_retry_at IS NOT NULL;
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_payment_client_webhooks_due_retry;
      DROP INDEX IF EXISTS idx_payments_environment_created_at;
      DROP INDEX IF EXISTS idx_payment_refunds_provider_refund_id;
      DROP INDEX IF EXISTS uq_payment_refunds_idempotency;
      ALTER TABLE payment_refunds DROP COLUMN IF EXISTS idempotency_key;
      ALTER TABLE payment_client_webhooks DROP COLUMN IF EXISTS last_attempt_at;
      ALTER TABLE payment_merchants DROP COLUMN IF EXISTS display_name;
    `);
  }
}
