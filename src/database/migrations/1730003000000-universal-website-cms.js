import { v4 as uuid } from "uuid";

const modules = {
  corporate: ["about", "services", "solutions", "portfolio", "technologies", "documentation", "team", "testimonials", "faq", "contact"],
  restaurant: ["about", "menu-categories", "menu-items", "offers", "opening-hours", "reservations", "gallery", "contact"],
  hotel: ["about", "room-categories", "rooms", "amenities", "facilities", "dining", "packages", "gallery", "contact"],
  bakery: ["about", "product-categories", "products", "flavours", "offers", "gallery", "contact"],
  hospital: ["about", "departments", "doctors", "treatments", "health-packages", "facilities", "consultation", "emergency", "contact"],
  school: ["about", "admissions", "faculty", "courses", "facilities", "events", "notices", "academic-calendar", "gallery", "contact"],
  ecommerce: ["about", "categories", "products", "offers", "brands", "reviews", "faq", "contact"],
  realEstate: ["about", "property-categories", "properties", "amenities", "agents", "offers", "contact"],
  salon: ["about", "services", "stylists", "packages", "offers", "gallery", "appointments", "contact"],
  gym: ["about", "programs", "trainers", "memberships", "facilities", "offers", "contact"],
  travel: ["about", "destinations", "packages", "itineraries", "offers", "gallery", "contact"],
  wedding: ["about", "services", "packages", "venues", "gallery", "testimonials", "contact"],
  automobile: ["about", "vehicles", "services", "parts", "offers", "dealers", "contact"],
  jewellery: ["about", "collections", "products", "offers", "custom-orders", "stores", "contact"],
  construction: ["about", "services", "projects", "capabilities", "team", "testimonials", "contact"],
  custom: ["about", "services", "projects", "testimonials", "faq", "contact"],
};

const title = (value) => value.replace(/[-_]/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
const fields = [
  { key: "name", label: "Name", type: "text", required: true, localized: true, order: 0 },
  { key: "slug", label: "Slug", type: "text", required: false, localized: false, order: 1 },
  { key: "shortDescription", label: "Short description", type: "multiline", required: false, localized: true, order: 2 },
  { key: "description", label: "Description", type: "rich_text", required: false, localized: true, order: 3 },
  { key: "imageUrl", label: "Image", type: "image", required: false, localized: false, order: 4 },
];
const specializedFields = {
  doctors: [{ key: "specialty", label: "Specialty", type: "text", required: true }, { key: "credentials", label: "Credentials", type: "text" }, { key: "appointmentUrl", label: "Appointment URL", type: "url" }],
  treatments: [{ key: "category", label: "Category", type: "text" }, { key: "duration", label: "Duration", type: "text" }],
  courses: [{ key: "level", label: "Level", type: "select", options: ["Primary", "Secondary", "Undergraduate", "Postgraduate"] }, { key: "duration", label: "Duration", type: "text" }],
  properties: [{ key: "location", label: "Location", type: "text", required: true }, { key: "price", label: "Price", type: "number" }, { key: "bedrooms", label: "Bedrooms", type: "number" }],
  products: [{ key: "price", label: "Price", type: "number" }, { key: "sku", label: "SKU", type: "text" }, { key: "inStock", label: "In stock", type: "boolean" }],
  menuItems: [{ key: "price", label: "Price", type: "number" }, { key: "vegetarian", label: "Vegetarian", type: "boolean" }],
  vehicles: [{ key: "make", label: "Make", type: "text" }, { key: "model", label: "Model", type: "text" }, { key: "year", label: "Year", type: "number" }],
  destinations: [{ key: "country", label: "Country", type: "text" }, { key: "duration", label: "Duration", type: "text" }],
};

export class UniversalWebsiteCms1730003000000 {
  name = "UniversalWebsiteCms1730003000000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS website_templates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug varchar(120) NOT NULL UNIQUE,
        name varchar(255) NOT NULL, industry varchar(120) NOT NULL, description text,
        version integer NOT NULL DEFAULT 1, status varchar(30) NOT NULL DEFAULT 'ACTIVE',
        default_locale varchar(20) NOT NULL DEFAULT 'en', supported_locales jsonb NOT NULL DEFAULT '["en"]',
        module_definitions jsonb NOT NULL DEFAULT '[]', created_by uuid, updated_by uuid,
        created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS website_modules (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), website_id uuid NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
        module_key varchar(120) NOT NULL, name varchar(255) NOT NULL, description text,
        kind varchar(30) NOT NULL DEFAULT 'COLLECTION', schema_version integer NOT NULL DEFAULT 1,
        field_definitions jsonb NOT NULL DEFAULT '[]', settings jsonb NOT NULL DEFAULT '{}',
        enabled boolean NOT NULL DEFAULT TRUE, sort_order integer NOT NULL DEFAULT 0,
        created_at timestamp NOT NULL DEFAULT NOW(), updated_at timestamp NOT NULL DEFAULT NOW(),
        UNIQUE(website_id, module_key)
      );
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES website_templates(id) ON DELETE SET NULL;
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS template_version integer NOT NULL DEFAULT 1;
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS supported_locales jsonb NOT NULL DEFAULT '["en"]';
      ALTER TABLE websites ADD COLUMN IF NOT EXISTS developer_mode boolean NOT NULL DEFAULT FALSE;
      CREATE INDEX IF NOT EXISTS IDX_WEBSITE_MODULES_WEBSITE ON website_modules(website_id, enabled, sort_order);
    `);

    const templates = [
      ["corporate-it", "Corporate and IT", "Corporate", "corporate"], ["restaurant", "Restaurant", "Food and beverage", "restaurant"],
      ["hotel-resort", "Hotel and Resort", "Hospitality", "hotel"], ["bakery", "Bakery and Cake Shop", "Food and beverage", "bakery"],
      ["hospital-clinic", "Hospital and Clinic", "Healthcare", "hospital"], ["school-college", "School and College", "Education", "school"],
      ["ecommerce", "E-commerce", "Retail", "ecommerce"], ["real-estate", "Real Estate", "Property", "realEstate"],
      ["salon-spa", "Salon and Spa", "Beauty", "salon"], ["gym-fitness", "Gym and Fitness", "Fitness", "gym"],
      ["travel-tourism", "Travel and Tourism", "Travel", "travel"], ["wedding-events", "Wedding and Events", "Events", "wedding"],
      ["automobile", "Automobile", "Automotive", "automobile"], ["jewellery", "Jewellery", "Retail", "jewellery"],
      ["construction", "Construction", "Construction", "construction"], ["custom", "Custom Business", "Custom", "custom"],
    ];
    for (const [slug, name, industry, key] of templates) {
      const definitions = modules[key].map((moduleKey, index) => ({ moduleKey, name: title(moduleKey), description: `Manage ${title(moduleKey).toLowerCase()}.`, kind: "COLLECTION", schemaVersion: 1, fields: [...fields, ...(specializedFields[moduleKey.replace(/-([a-z])/g, (_, character) => character.toUpperCase())] || [])], sortOrder: index }));
      await queryRunner.query(`INSERT INTO website_templates(slug,name,industry,description,module_definitions) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(slug) DO NOTHING`, [slug, name, industry, `${name} website template`, JSON.stringify(definitions)]);
    }
  }

  async down(queryRunner) {
    await queryRunner.query(`ALTER TABLE websites DROP COLUMN IF EXISTS developer_mode, DROP COLUMN IF EXISTS supported_locales, DROP COLUMN IF EXISTS template_version, DROP COLUMN IF EXISTS template_id`);
    await queryRunner.query(`DROP TABLE IF EXISTS website_modules, website_templates CASCADE`);
  }
}
