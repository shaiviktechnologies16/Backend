const modules = [
  ["about", "About"],
  ["services", "Services"],
  ["solutions", "Solutions"],
  ["portfolio", "Portfolio"],
  ["technologies", "Technology Stack"],
  ["documentation", "Developer Documentation"],
  ["team", "Team"],
  ["testimonials", "Testimonials"],
  ["faq", "FAQ"],
  ["contact", "Contact"],
];

const fields = [
  { key: "name", label: "Name", type: "text", required: true, localized: true, order: 0 },
  { key: "slug", label: "Slug", type: "text", localized: false, order: 1 },
  { key: "shortDescription", label: "Short description", type: "multiline", localized: true, order: 2 },
  { key: "description", label: "Description", type: "rich_text", localized: true, order: 3 },
  { key: "imageUrl", label: "Image", type: "image", localized: false, order: 4 },
];

export class FixCorporateWebsiteTemplate1730003100000 {
  name = "FixCorporateWebsiteTemplate1730003100000";

  async up(queryRunner) {
    const definitions = modules.map(([moduleKey, name], sortOrder) => ({
      moduleKey,
      name,
      description: `Manage ${name.toLowerCase()}.`,
      kind: "COLLECTION",
      schemaVersion: 1,
      fields,
      sortOrder,
    }));
    await queryRunner.query(
      `UPDATE website_templates SET module_definitions = $1::jsonb, version = version + 1 WHERE slug = 'corporate-it'`,
      [JSON.stringify(definitions)],
    );
  }

  async down() {}
}
