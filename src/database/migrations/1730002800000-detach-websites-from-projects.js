export class DetachWebsitesFromProjects1730002800000 {
  name = "DetachWebsitesFromProjects1730002800000";

  async up(queryRunner) {
    await queryRunner.query("ALTER TABLE websites ALTER COLUMN project_id DROP NOT NULL");
    await queryRunner.query("ALTER TABLE websites DROP CONSTRAINT IF EXISTS websites_project_id_key");
    await queryRunner.query("ALTER TABLE websites DROP CONSTRAINT IF EXISTS websites_project_id_fkey");
  }

  async down(queryRunner) {
    await queryRunner.query("ALTER TABLE websites ADD CONSTRAINT websites_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE");
    await queryRunner.query("ALTER TABLE websites ADD CONSTRAINT websites_project_id_key UNIQUE (project_id)");
    await queryRunner.query("ALTER TABLE websites ALTER COLUMN project_id SET NOT NULL");
  }
}
