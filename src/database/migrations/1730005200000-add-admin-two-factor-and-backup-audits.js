export class AddAdminTwoFactorAndBackupAudits1730005200000 {
  name = "AddAdminTwoFactorAndBackupAudits1730005200000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS admin_two_factor_auth (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT false,
        secret_encrypted text NULL,
        verified_at timestamp NULL,
        recovery_codes_hash jsonb NOT NULL DEFAULT '[]'::jsonb,
        updated_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS payment_backup_audits (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        backup_created_at timestamp NOT NULL,
        backup_file_name varchar(255) NOT NULL,
        backup_size_bytes bigint NOT NULL DEFAULT 0,
        encrypted boolean NOT NULL DEFAULT true,
        restore_tested_at timestamp NULL,
        restore_status varchar(32) NOT NULL DEFAULT 'NOT_TESTED',
        encrypted_secret_verified boolean NOT NULL DEFAULT false,
        table_counts jsonb NULL,
        notes text NULL,
        created_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payment_backup_audits_created
        ON payment_backup_audits(backup_created_at DESC);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP TABLE IF EXISTS payment_backup_audits;
      DROP TABLE IF EXISTS admin_two_factor_auth;
    `);
  }
}
