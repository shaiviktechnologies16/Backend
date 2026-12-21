export class AddCertificationQrAndAlerts1730005100000 {
  name = "AddCertificationQrAndAlerts1730005100000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE payment_provider_configs
        ADD COLUMN IF NOT EXISTS certification_status varchar(32) NOT NULL DEFAULT 'NOT_CONFIGURED',
        ADD COLUMN IF NOT EXISTS dynamic_qr_available boolean NOT NULL DEFAULT false;

      UPDATE payment_provider_configs
      SET certification_status = CASE
        WHEN key_id_encrypted IS NOT NULL AND key_secret_encrypted IS NOT NULL THEN 'CONFIGURED'
        ELSE 'NOT_CONFIGURED'
      END
      WHERE certification_status = 'NOT_CONFIGURED';

      ALTER TABLE payment_webhook_events
        ADD COLUMN IF NOT EXISTS processing_status varchar(24) NOT NULL DEFAULT 'RECEIVED',
        ADD COLUMN IF NOT EXISTS processing_attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS last_error text NULL;

      UPDATE payment_webhook_events
      SET processing_status = CASE
        WHEN processed = true THEN 'PROCESSED'
        ELSE 'RECEIVED'
      END;

      CREATE TABLE IF NOT EXISTS payment_security_alerts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        severity varchar(16) NOT NULL DEFAULT 'high',
        alert_type varchar(64) NOT NULL,
        provider varchar(40) NULL,
        application_id uuid NULL,
        payment_id varchar(64) NULL,
        status varchar(24) NOT NULL DEFAULT 'OPEN',
        metadata jsonb NULL,
        created_at timestamp NOT NULL DEFAULT NOW(),
        resolved_at timestamp NULL
      );

      CREATE INDEX IF NOT EXISTS idx_payment_security_alerts_status
        ON payment_security_alerts(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_payment_security_alerts_app
        ON payment_security_alerts(application_id);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP TABLE IF EXISTS payment_security_alerts;
      ALTER TABLE payment_webhook_events
        DROP COLUMN IF EXISTS last_error,
        DROP COLUMN IF EXISTS processing_attempts,
        DROP COLUMN IF EXISTS processing_status;
      ALTER TABLE payment_provider_configs
        DROP COLUMN IF EXISTS dynamic_qr_available,
        DROP COLUMN IF EXISTS certification_status;
    `);
  }
}
