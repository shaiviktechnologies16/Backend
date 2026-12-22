export class CreateConversationLearningSignals1730001600000 {
  name = "CreateConversationLearningSignals1730001600000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE conversation_learning_signals (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id UUID NOT NULL,
        project_id UUID NOT NULL,
        agent_id UUID NOT NULL,
        conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        message_id UUID NULL REFERENCES messages(id) ON DELETE SET NULL,
        visitor_id_hash VARCHAR(64) NULL,
        rating VARCHAR(16) NOT NULL CHECK (rating IN ('POSITIVE', 'NEGATIVE')),
        reason VARCHAR(500) NULL,
        user_message TEXT NULL,
        assistant_message TEXT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DISMISSED')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reviewed_at TIMESTAMPTZ NULL,
        reviewed_by UUID NULL
      );
      CREATE INDEX idx_learning_signals_project_status
        ON conversation_learning_signals(project_id, status, created_at DESC);
      CREATE INDEX idx_learning_signals_conversation
        ON conversation_learning_signals(conversation_id);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`DROP TABLE IF EXISTS conversation_learning_signals`);
  }
}
