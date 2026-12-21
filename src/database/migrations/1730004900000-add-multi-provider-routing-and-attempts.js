export class AddMultiProviderRoutingAndAttempts1730004900000 {
  name = "AddMultiProviderRoutingAndAttempts1730004900000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE payment_applications
        ADD COLUMN IF NOT EXISTS routing_mode varchar(20) NOT NULL DEFAULT 'PRIORITY',
        ADD COLUMN IF NOT EXISTS fixed_provider varchar(40) NULL;

      ALTER TABLE payment_provider_configs
        ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS health_status varchar(32) NOT NULL DEFAULT 'CONFIGURED',
        ADD COLUMN IF NOT EXISTS capabilities jsonb NOT NULL DEFAULT '{"upiIntent":true,"dynamicQr":true,"refunds":true,"partialRefunds":true,"webhooks":true}'::jsonb,
        ADD COLUMN IF NOT EXISTS config_encrypted text NULL,
        ADD COLUMN IF NOT EXISTS last_latency_ms integer NULL,
        ADD COLUMN IF NOT EXISTS last_health_check_at timestamp NULL;

      UPDATE payment_provider_configs
      SET health_status = CASE
        WHEN is_active = false THEN 'DISABLED'
        WHEN key_id_encrypted IS NOT NULL AND key_secret_encrypted IS NOT NULL THEN 'CONFIGURED'
        ELSE 'CONFIGURATION_ERROR'
      END;

      ALTER TABLE payments
        ADD COLUMN IF NOT EXISTS selected_provider varchar(40) NULL;

      UPDATE payments
      SET selected_provider = provider
      WHERE selected_provider IS NULL AND provider IS NOT NULL;

      CREATE TABLE IF NOT EXISTS payment_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_uuid uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        payment_id varchar(64) NOT NULL,
        provider varchar(40) NOT NULL,
        attempt_number integer NOT NULL,
        status varchar(40) NOT NULL,
        provider_order_id varchar(160) NULL,
        provider_payment_id varchar(160) NULL,
        provider_reference varchar(160) NULL,
        response_time_ms integer NULL,
        failure_code varchar(80) NULL,
        failure_reason text NULL,
        started_at timestamp NOT NULL DEFAULT NOW(),
        completed_at timestamp NULL
      );

      CREATE INDEX IF NOT EXISTS idx_payment_attempts_payment_uuid
        ON payment_attempts(payment_uuid);
      CREATE INDEX IF NOT EXISTS idx_payment_attempts_payment_id_num
        ON payment_attempts(payment_id, attempt_number);
      CREATE INDEX IF NOT EXISTS idx_payment_attempts_provider_status
        ON payment_attempts(provider, status);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP TABLE IF EXISTS payment_attempts;
      ALTER TABLE payments DROP COLUMN IF EXISTS selected_provider;
      ALTER TABLE payment_provider_configs
        DROP COLUMN IF EXISTS last_health_check_at,
        DROP COLUMN IF EXISTS last_latency_ms,
        DROP COLUMN IF EXISTS config_encrypted,
        DROP COLUMN IF EXISTS capabilities,
        DROP COLUMN IF EXISTS health_status,
        DROP COLUMN IF EXISTS priority;
      ALTER TABLE payment_applications
        DROP COLUMN IF EXISTS fixed_provider,
        DROP COLUMN IF EXISTS routing_mode;
    `);
  }
}
