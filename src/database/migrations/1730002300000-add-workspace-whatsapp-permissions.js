import { v4 as uuid } from "uuid";

export class AddWorkspaceWhatsappPermissions1730002300000 {
  name = "AddWorkspaceWhatsappPermissions1730002300000";

  async up(queryRunner) {
    const permissions = [
      {
        module: "whatsapp",
        key: "whatsapp.view",
        description: "View workspace WhatsApp notification settings",
      },
    ];

    for (const permission of permissions) {
      await queryRunner.query(
        `
          INSERT INTO permissions (
            id,
            module,
            permission_key,
            description,
            created_at
          )
          VALUES ($1, $2, $3, $4, NOW())
          ON CONFLICT (permission_key)
          DO NOTHING
        `,
        [uuid(), permission.module, permission.key, permission.description],
      );
    }

    // Assign these permissions to the built-in owner role where that role is
    // present. The permission middleware also grants organization owners full
    // access directly, so this remains safe across older databases without the
    // role row.
    await queryRunner.query(`
      INSERT INTO role_permissions (id, role_id, permission_id, created_at)
      SELECT gen_random_uuid(), roles.id, permissions.id, NOW()
      FROM roles
      CROSS JOIN permissions
      WHERE roles.name = 'WORKSPACE_OWNER'
        AND permissions.permission_key = 'whatsapp.view'
      ON CONFLICT (role_id, permission_id) DO NOTHING
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DELETE FROM role_permissions
      WHERE permission_id IN (
        SELECT id FROM permissions
        WHERE permission_key = 'whatsapp.view'
      )
    `);

    await queryRunner.query(`
      DELETE FROM permissions
      WHERE permission_key = 'whatsapp.view'
    `);
  }
}
