export class AddLoginFeatureIcons1730005900000 {
  name = "AddLoginFeatureIcons1730005900000";

  async up(queryRunner) {
    for (const name of ["login_feature1_icon", "login_feature2_icon", "login_feature3_icon"]) {
      await queryRunner.query(
        `ALTER TABLE "company_profiles" ADD COLUMN IF NOT EXISTS "${name}" varchar(50)`,
      );
    }
  }

  async down(queryRunner) {
    for (const name of ["login_feature3_icon", "login_feature2_icon", "login_feature1_icon"]) {
      await queryRunner.query(
        `ALTER TABLE "company_profiles" DROP COLUMN IF EXISTS "${name}"`,
      );
    }
  }
}
