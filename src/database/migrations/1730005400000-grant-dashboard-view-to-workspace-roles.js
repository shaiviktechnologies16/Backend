export class GrantDashboardViewToWorkspaceRoles1730005400000 {
  name = "GrantDashboardViewToWorkspaceRoles1730005400000";

  async up(queryRunner) {
    await queryRunner.query(`
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id
      FROM roles r
      CROSS JOIN permissions p
      WHERE r.name IN ('WORKSPACE_OWNER', 'WORKSPACE_MEMBER')
        AND p.permission_key = 'dashboard.view'
      ON CONFLICT DO NOTHING
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DELETE FROM role_permissions rp
      USING roles r, permissions p
      WHERE rp.role_id = r.id
        AND rp.permission_id = p.id
        AND r.name IN ('WORKSPACE_OWNER', 'WORKSPACE_MEMBER')
        AND p.permission_key = 'dashboard.view'
    `);
  }
}
