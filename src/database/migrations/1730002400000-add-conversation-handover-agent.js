export class AddConversationHandoverAgent1730002400000 {
  name = "AddConversationHandoverAgent1730002400000";

  async up(queryRunner) {
    if (!(await queryRunner.hasTable("conversations"))) return;

    const table = await queryRunner.getTable("conversations");
    if (!table?.findColumnByName("handover_agent_id")) {
      await queryRunner.query(
        `ALTER TABLE conversations ADD COLUMN handover_agent_id uuid NULL`,
      );
    }
  }

  async down(queryRunner) {
    if (!(await queryRunner.hasTable("conversations"))) return;

    const table = await queryRunner.getTable("conversations");
    if (table?.findColumnByName("handover_agent_id")) {
      await queryRunner.query(
        `ALTER TABLE conversations DROP COLUMN handover_agent_id`,
      );
    }
  }
}
