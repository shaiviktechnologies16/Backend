export class CreateUploadedImageSerialSequence1730003500000 {
  name = "CreateUploadedImageSerialSequence1730003500000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE SEQUENCE IF NOT EXISTS uploaded_image_serial_seq
      START WITH 10000000001
      INCREMENT BY 1
      NO MINVALUE
      NO MAXVALUE
      CACHE 1
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(
      "DROP SEQUENCE IF EXISTS uploaded_image_serial_seq",
    );
  }
}
