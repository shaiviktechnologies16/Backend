export class HardenShaivikPaymentsSecurity1730005000000 {
  name = "HardenShaivikPaymentsSecurity1730005000000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE payment_applications
        ADD COLUMN IF NOT EXISTS secret_version integer NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS rotated_at timestamp NULL,
        ADD COLUMN IF NOT EXISTS last_used_at timestamp NULL,
        ADD COLUMN IF NOT EXISTS last_used_ip_hash varchar(64) NULL,
        ADD COLUMN IF NOT EXISTS previous_webhook_secret_encrypted text NULL,
        ADD COLUMN IF NOT EXISTS previous_webhook_secret_expires_at timestamp NULL,
        ADD COLUMN IF NOT EXISTS min_payment_amount numeric(14,2) NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS max_payment_amount numeric(14,2) NOT NULL DEFAULT 100000,
        ADD COLUMN IF NOT EXISTS max_refund_amount numeric(14,2) NOT NULL DEFAULT 100000,
        ADD COLUMN IF NOT EXISTS max_daily_payment_volume numeric(14,2) NOT NULL DEFAULT 1000000,
        ADD COLUMN IF NOT EXISTS max_daily_refund_volume numeric(14,2) NOT NULL DEFAULT 500000,
        ADD COLUMN IF NOT EXISTS refund_approval_required_above numeric(14,2) NULL;

      ALTER TABLE payment_provider_configs
        ADD COLUMN IF NOT EXISTS secret_version integer NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS rotated_at timestamp NULL,
        ADD COLUMN IF NOT EXISTS previous_webhook_secret_encrypted text NULL,
        ADD COLUMN IF NOT EXISTS previous_webhook_secret_expires_at timestamp NULL;

      ALTER TABLE payments
        ADD COLUMN IF NOT EXISTS idempotency_key varchar(128) NULL,
        ADD COLUMN IF NOT EXISTS idempotency_payload_hash varchar(64) NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_app_idempotency_key
        ON payments(application_id, idempotency_key)
        WHERE idempotency_key IS NOT NULL;

      CREATE TABLE IF NOT EXISTS payment_audit_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_user_id varchar(120) NULL,
        merchant_id uuid NULL,
        application_id uuid NULL,
        payment_id varchar(64) NULL,
        action varchar(80) NOT NULL,
        request_id varchar(120) NULL,
        metadata jsonb NULL,
        created_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payment_audit_logs_payment_id
        ON payment_audit_logs(payment_id);
      CREATE INDEX IF NOT EXISTS idx_payment_audit_logs_app_created
        ON payment_audit_logs(application_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_payment_audit_logs_action
        ON payment_audit_logs(action);

      DO $$ BEGIN
        ALTER TABLE payments
          ADD CONSTRAINT chk_payments_amount_positive CHECK (amount > 0);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;

      DO $$ BEGIN
        ALTER TABLE payment_refunds
          ADD CONSTRAINT chk_payment_refunds_amount_positive CHECK (amount > 0);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;

      DO $$ BEGIN
        ALTER TABLE payment_applications
          ADD CONSTRAINT chk_payment_apps_env_valid CHECK (environment IN ('TEST', 'LIVE'));
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;

      DO $$ BEGIN
        ALTER TABLE payment_applications
          ADD CONSTRAINT chk_payment_apps_routing_valid CHECK (routing_mode IN ('PRIORITY', 'FIXED'));
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE payment_applications DROP CONSTRAINT IF EXISTS chk_payment_apps_routing_valid;
      ALTER TABLE payment_applications DROP CONSTRAINT IF EXISTS chk_payment_apps_env_valid;
      ALTER TABLE payment_refunds DROP CONSTRAINT IF EXISTS chk_payment_refunds_amount_positive;
      ALTER TABLE payments DROP CONSTRAINT IF EXISTS chk_payments_amount_positive;
      DROP TABLE IF EXISTS payment_audit_logs;
      DROP INDEX IF EXISTS uq_payments_app_idempotency_key;
      ALTER TABLE payments
        DROP COLUMN IF EXISTS idempotency_payload_hash,
        DROP COLUMN IF EXISTS idempotency_key;
      ALTER TABLE payment_provider_configs
        DROP COLUMN IF EXISTS previous_webhook_secret_expires_at,
        DROP COLUMN IF EXISTS previous_webhook_secret_encrypted,
        DROP COLUMN IF EXISTS rotated_at,
        DROP COLUMN IF EXISTS secret_version;
      ALTER TABLE payment_applications
        DROP COLUMN IF EXISTS refund_approval_required_above,
        DROP COLUMN IF EXISTS max_daily_refund_volume,
        DROP COLUMN IF EXISTS max_daily_payment_volume,
        DROP COLUMN IF EXISTS max_refund_amount,
        DROP COLUMN IF EXISTS max_payment_amount,
        DROP COLUMN IF EXISTS min_payment_amount,
        DROP COLUMN IF EXISTS previous_webhook_secret_expires_at,
        DROP COLUMN IF EXISTS previous_webhook_secret_encrypted,
        DROP COLUMN IF EXISTS last_used_ip_hash,
        DROP COLUMN IF EXISTS last_used_at,
        DROP COLUMN IF EXISTS rotated_at,
        DROP COLUMN IF EXISTS secret_version;
    `);
  }
}
