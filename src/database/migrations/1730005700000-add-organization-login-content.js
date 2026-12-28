export class AddOrganizationLoginContent1730005700000 {
  name = "AddOrganizationLoginContent1730005700000";

  async up(queryRunner) {
    const columns = [
      ["login_headline_line1", "varchar(255)"],
      ["login_headline_line2", "varchar(255)"],
      ["login_headline_highlight", "varchar(255)"],
      ["login_description", "text"],
      ["login_feature1_title", "varchar(255)"],
      ["login_feature1_subtitle", "varchar(255)"],
      ["login_feature2_title", "varchar(255)"],
      ["login_feature2_subtitle", "varchar(255)"],
      ["login_feature3_title", "varchar(255)"],
      ["login_feature3_subtitle", "varchar(255)"],
      ["login_copyright", "varchar(255)"],
      ["login_font_family", "varchar(100)"],
      ["login_icon", "varchar(1000)"],
    ];

    for (const [name, type] of columns) {
      await queryRunner.query(
        `ALTER TABLE "company_profiles" ADD COLUMN IF NOT EXISTS "${name}" ${type}`,
      );
    }
  }

  async down(queryRunner) {
    const columns = [
      "login_headline_line1", "login_headline_line2", "login_headline_highlight",
      "login_description", "login_feature1_title", "login_feature1_subtitle",
      "login_feature2_title", "login_feature2_subtitle", "login_feature3_title",
      "login_feature3_subtitle", "login_copyright", "login_font_family", "login_icon",
    ];

    for (const name of columns) {
      await queryRunner.query(
        `ALTER TABLE "company_profiles" DROP COLUMN IF EXISTS "${name}"`,
      );
    }
  }
}
