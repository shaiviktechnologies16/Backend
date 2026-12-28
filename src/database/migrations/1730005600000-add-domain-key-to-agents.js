export class AddDomainKeyToAgents1730005600000 {
  name = "AddDomainKeyToAgents1730005600000";

  async up(queryRunner) {
    const table = await queryRunner.getTable("agents");
    if (!table || table.findColumnByName("domain_key")) {
      return;
    }

    await queryRunner.query(
      `ALTER TABLE "agents" ADD COLUMN "domain_key" varchar(50) NOT NULL DEFAULT 'general'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agents" ADD CONSTRAINT "CHK_agents_domain_key" CHECK ("domain_key" IN ('general', 'food', 'services', 'ecommerce', 'real_estate'))`,
    );
  }

  async down(queryRunner) {
    const table = await queryRunner.getTable("agents");
    if (!table || !table.findColumnByName("domain_key")) {
      return;
    }

    await queryRunner.query(
      `ALTER TABLE "agents" DROP CONSTRAINT IF EXISTS "CHK_agents_domain_key"`,
    );
    await queryRunner.query(`ALTER TABLE "agents" DROP COLUMN "domain_key"`);
  }
}
