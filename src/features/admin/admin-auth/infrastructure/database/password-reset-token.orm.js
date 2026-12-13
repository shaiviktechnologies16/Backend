import { EntitySchema } from "typeorm";

export const PasswordResetTokenOrm = new EntitySchema({
  name: "PasswordResetToken",
  tableName: "password_reset_tokens",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    tokenHash: { type: String, name: "token_hash", unique: true },
    portal: { type: String, nullable: true },
    expiresAt: { type: Date, name: "expires_at" },
    usedAt: { type: Date, name: "used_at", nullable: true },
    createdAt: { type: Date, name: "created_at", createDate: true },
  },
  relations: {
    user: {
      type: "many-to-one",
      target: "User",
      joinColumn: { name: "user_id" },
      onDelete: "CASCADE",
    },
  },
});
