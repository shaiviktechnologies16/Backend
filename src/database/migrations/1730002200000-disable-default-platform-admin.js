import bcrypt from "bcryptjs";
import crypto from "node:crypto";

const DEFAULT_ADMIN_EMAIL = "admin@ai-platform.com";
const DEFAULT_ADMIN_PASSWORD = "Admin@123";

export class DisableDefaultPlatformAdmin1730002200000 {
  async up(queryRunner) {
    const seededUsers = await queryRunner.query(
      `SELECT id, password_hash FROM users WHERE lower(email) = lower($1) LIMIT 1`,
      [DEFAULT_ADMIN_EMAIL],
    );
    const seededUser = seededUsers[0];
    if (!seededUser?.password_hash) return;

    // Preserve accounts whose owner already replaced the published seed
    // password. Disable only the still-default credential.
    const stillUsesPublishedPassword = await bcrypt.compare(
      DEFAULT_ADMIN_PASSWORD,
      seededUser.password_hash,
    );
    if (!stillUsesPublishedPassword) return;

    const unreachablePassword = crypto.randomBytes(48).toString("base64url");
    const passwordHash = await bcrypt.hash(unreachablePassword, 12);
    await queryRunner.query(
      `UPDATE users
       SET is_active = false, password_hash = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [passwordHash, seededUser.id],
    );
  }

  async down() {
    // Deliberately irreversible: restoring the published default credential
    // would reintroduce a known production login.
  }
}
