export class ResetUploadedImageSerialSequence1730003600000 {
  name = "ResetUploadedImageSerialSequence1730003600000";

  async up(queryRunner) {
    await queryRunner.query(
      "ALTER SEQUENCE uploaded_image_serial_seq RESTART WITH 10000000001",
    );
  }

  // Keep the sequence monotonic if this migration is rolled back. Rewinding it
  // could duplicate names already issued to uploaded images.
  async down() {}
}
