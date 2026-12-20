export class LimitUploadedImageSerialToTenDigits1730003700000 {
  name = "LimitUploadedImageSerialToTenDigits1730003700000";

  async up(queryRunner) {
    // Earlier uploads were stored with an extra trailing sequence digit
    // (for example, 10000000001.jpg). Convert the displayed/database name
    // while leaving the storage key intact; downloads resolve by storage key.
    await queryRunner.query(`
      UPDATE uploads
      SET original_name = (
        substring(original_name FROM '^([0-9]+)')::bigint - 9000000001
      )::text || substring(original_name FROM '(\\.[^.]+)$')
      WHERE mime_type ILIKE 'image/%'
        AND original_name ~ '^1[0-8][0-9]{9}\\.[A-Za-z0-9]+$'
    `);

    await queryRunner.query(`
      ALTER SEQUENCE uploaded_image_serial_seq
      MINVALUE 1000000000
      MAXVALUE 9999999999
      RESTART WITH 1000000000
    `);

    await queryRunner.query(`
      SELECT setval(
        'uploaded_image_serial_seq',
        COALESCE(MAX(substring(original_name FROM '^([0-9]+)')::bigint), 1000000000),
        COUNT(*) > 0
      )
      FROM uploads
      WHERE mime_type ILIKE 'image/%'
        AND original_name ~ '^1[0-9]{9}\\.[A-Za-z0-9]+$'
    `);
  }

  // Keep the bounded serial format in place if this migration is rolled back.
  async down() {}
}
