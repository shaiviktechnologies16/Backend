export class CreatePasswordResetTokens1730002600000 {
  name = "CreatePasswordResetTokens1730002600000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash varchar(128) NOT NULL UNIQUE,
        portal varchar(32),
        expires_at timestamp NOT NULL,
        used_at timestamp NULL,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      "CREATE INDEX IF NOT EXISTS password_reset_tokens_user_id_idx ON password_reset_tokens (user_id)",
    );
  }

  async down(queryRunner) {
    await queryRunner.query("DROP TABLE IF EXISTS password_reset_tokens");
  }
}
