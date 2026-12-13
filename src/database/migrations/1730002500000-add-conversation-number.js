export class AddConversationNumber1730002500000 {
  name = "AddConversationNumber1730002500000";

  async up(queryRunner) {
    await queryRunner.query(
      "CREATE SEQUENCE IF NOT EXISTS conversations_conversation_number_seq START WITH 1000",
    );
    await queryRunner.query(
      "ALTER TABLE conversations ADD COLUMN IF NOT EXISTS conversation_number integer",
    );
    await queryRunner.query(`
      WITH numbered AS (
        SELECT id, 999 + ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS number
        FROM conversations
        WHERE conversation_number IS NULL
      )
      UPDATE conversations AS conversation
      SET conversation_number = numbered.number
      FROM numbered
      WHERE conversation.id = numbered.id
    `);
    await queryRunner.query(`
      SELECT setval(
        'conversations_conversation_number_seq',
        GREATEST(COALESCE((SELECT MAX(conversation_number) FROM conversations), 999) + 1, 1000),
        false
      )
    `);
    await queryRunner.query(
      "ALTER TABLE conversations ALTER COLUMN conversation_number SET DEFAULT nextval('conversations_conversation_number_seq')",
    );
    await queryRunner.query(
      "ALTER TABLE conversations ALTER COLUMN conversation_number SET NOT NULL",
    );
    await queryRunner.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS conversations_conversation_number_key ON conversations (conversation_number)",
    );
  }

  async down(queryRunner) {
    await queryRunner.query(
      "DROP INDEX IF EXISTS conversations_conversation_number_key",
    );
    await queryRunner.query(
      "ALTER TABLE conversations DROP COLUMN IF EXISTS conversation_number",
    );
    await queryRunner.query(
      "DROP SEQUENCE IF EXISTS conversations_conversation_number_seq",
    );
  }
}
