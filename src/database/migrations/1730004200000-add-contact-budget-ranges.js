export class AddContactBudgetRanges1730004200000 {
  name = "AddContactBudgetRanges1730004200000";

  async up(queryRunner) {
    await queryRunner.query(`
      UPDATE website_modules
      SET field_definitions = COALESCE(field_definitions, '[]'::jsonb) || '[{"key":"budgetRanges","label":"Approximate budget options (one per line or comma-separated)","type":"multiline","required":false,"localized":false,"order":12}]'::jsonb
      WHERE module_key = 'contact'
        AND NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements(COALESCE(field_definitions, '[]'::jsonb)) AS elem
          WHERE elem->>'key' = 'budgetRanges'
        );

      UPDATE website_content_entries
      SET
        content = jsonb_set(
          COALESCE(content, '{}'::jsonb),
          '{budgetRanges}',
          to_jsonb(E'Under $10k\n$10k – $25k\n$25k – $50k\n$50k+'::text),
          true
        ),
        published_content = CASE
          WHEN published_content IS NOT NULL THEN jsonb_set(
            published_content,
            '{budgetRanges}',
            to_jsonb(E'Under $10k\n$10k – $25k\n$25k – $50k\n$50k+'::text),
            true
          )
          ELSE published_content
        END
      WHERE collection = 'contact'
        AND (content->>'budgetRanges' IS NULL OR btrim(content->>'budgetRanges') = '');
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      UPDATE website_modules
      SET field_definitions = COALESCE(
        (
          SELECT jsonb_agg(elem)
          FROM jsonb_array_elements(COALESCE(field_definitions, '[]'::jsonb)) AS elem
          WHERE elem->>'key' <> 'budgetRanges'
        ),
        '[]'::jsonb
      )
      WHERE module_key = 'contact';
    `);
  }
}
