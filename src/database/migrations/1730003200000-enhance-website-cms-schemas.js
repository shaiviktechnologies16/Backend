const f = (key, label, type, extra = {}) => ({
  key,
  label,
  type,
  required: false,
  localized: false,
  ...extra,
});

const SINGLETON_SCHEMAS = {
  about: {
    name: "About",
    description: "Company overview, mission, vision, and background.",
    kind: "SINGLETON",
    fields: [
      f("companyName", "Company name", "text", { required: true, localized: true, order: 0 }),
      f("tagline", "Tagline", "text", { localized: true, order: 1 }),
      f("shortDescription", "Short description", "multiline", { localized: true, order: 2 }),
      f("description", "Detailed description", "rich_text", { localized: true, order: 3 }),
      f("mission", "Mission", "multiline", { localized: true, order: 4 }),
      f("vision", "Vision", "multiline", { localized: true, order: 5 }),
      f("establishedYear", "Established year", "number", { order: 6 }),
      f("imageUrl", "Company image", "image", { order: 7 }),
    ],
  },
  contact: {
    name: "Contact Information",
    description: "Phone numbers, email addresses, office address, business hours, and social links.",
    kind: "SINGLETON",
    fields: [
      f("phone", "Primary phone", "text", { required: true, order: 0 }),
      f("alternatePhone", "Alternate phone", "text", { order: 1 }),
      f("email", "Contact email", "email", { required: true, order: 2 }),
      f("whatsapp", "WhatsApp number", "text", { order: 3 }),
      f("address", "Office address", "multiline", { localized: true, order: 4 }),
      f("businessHours", "Business hours", "multiline", { localized: true, order: 5 }),
      f("mapUrl", "Google Maps URL", "url", { order: 6 }),
      f("linkedin", "LinkedIn URL", "url", { order: 7 }),
      f("twitter", "X / Twitter URL", "url", { order: 8 }),
      f("instagram", "Instagram URL", "url", { order: 9 }),
      f("facebook", "Facebook URL", "url", { order: 10 }),
      f("youtube", "YouTube URL", "url", { order: 11 }),
    ],
  },
  branding: {
    name: "Branding",
    description: "Brand identity, colors, logo, and favicon.",
    kind: "SINGLETON",
    fields: [
      f("brandName", "Brand name", "text", { required: true, localized: true, order: 0 }),
      f("tagline", "Brand tagline", "text", { localized: true, order: 1 }),
      f("primaryColor", "Primary color (hex)", "text", { order: 2 }),
      f("secondaryColor", "Secondary color (hex)", "text", { order: 3 }),
      f("logoUrl", "Primary logo", "image", { order: 4 }),
      f("faviconUrl", "Favicon", "image", { order: 5 }),
    ],
  },
  "opening-hours": {
    name: "Opening Hours",
    description: "Daily operating hours and holiday schedule.",
    kind: "SINGLETON",
    fields: [
      f("weekdays", "Weekday hours", "text", { required: true, localized: true, order: 0 }),
      f("weekends", "Weekend hours", "text", { localized: true, order: 1 }),
      f("holidays", "Holiday note", "multiline", { localized: true, order: 2 }),
    ],
  },
  emergency: {
    name: "Emergency Care",
    description: "24/7 emergency helpline and trauma unit information.",
    kind: "SINGLETON",
    fields: [
      f("helplineNumber", "Emergency helpline", "text", { required: true, order: 0 }),
      f("ambulanceNumber", "Ambulance number", "text", { order: 1 }),
      f("instructions", "Emergency instructions", "rich_text", { localized: true, order: 2 }),
    ],
  },
  consultation: {
    name: "Consultation Info",
    description: "OPD timings and appointment booking guidelines.",
    kind: "SINGLETON",
    fields: [
      f("timings", "OPD timings", "multiline", { required: true, localized: true, order: 0 }),
      f("bookingPhone", "Booking phone", "text", { order: 1 }),
      f("bookingUrl", "Online booking URL", "url", { order: 2 }),
    ],
  },
  admissions: {
    name: "Admissions",
    description: "Admission process, eligibility, and key dates.",
    kind: "SINGLETON",
    fields: [
      f("overview", "Admission overview", "rich_text", { required: true, localized: true, order: 0 }),
      f("eligibility", "Eligibility criteria", "multiline", { localized: true, order: 1 }),
      f("applyUrl", "Application portal URL", "url", { order: 2 }),
    ],
  },
  "academic-calendar": {
    name: "Academic Calendar",
    description: "Academic year schedule and term dates.",
    kind: "SINGLETON",
    fields: [
      f("academicYear", "Academic year", "text", { required: true, order: 0 }),
      f("schedule", "Term & holiday schedule", "rich_text", { localized: true, order: 1 }),
    ],
  },
};

const COLLECTION_SCHEMAS = {
  services: {
    name: "Services",
    fields: [
      f("name", "Service name", "text", { required: true, localized: true, order: 0 }),
      f("slug", "Slug", "text", { order: 1 }),
      f("shortDescription", "Short description", "multiline", { localized: true, order: 2 }),
      f("description", "Detailed description", "rich_text", { localized: true, order: 3 }),
      f("icon", "Icon name", "text", { order: 4 }),
      f("imageUrl", "Service image", "image", { order: 5 }),
    ],
  },
  solutions: {
    name: "Solutions",
    fields: [
      f("name", "Solution name", "text", { required: true, localized: true, order: 0 }),
      f("slug", "Slug", "text", { order: 1 }),
      f("industry", "Target industry", "text", { localized: true, order: 2 }),
      f("shortDescription", "Short description", "multiline", { localized: true, order: 3 }),
      f("description", "Detailed description", "rich_text", { localized: true, order: 4 }),
      f("imageUrl", "Solution image", "image", { order: 5 }),
    ],
  },
  portfolio: {
    name: "Portfolio",
    fields: [
      f("name", "Project name", "text", { required: true, localized: true, order: 0 }),
      f("slug", "Slug", "text", { order: 1 }),
      f("client", "Client name", "text", { order: 2 }),
      f("technologies", "Technologies used", "text", { order: 3 }),
      f("description", "Project description", "rich_text", { localized: true, order: 4 }),
      f("projectUrl", "Project URL", "url", { order: 5 }),
      f("imageUrl", "Project screenshot", "image", { order: 6 }),
    ],
  },
  technologies: {
    name: "Technology Stack",
    fields: [
      f("name", "Technology name", "text", { required: true, localized: true, order: 0 }),
      f("category", "Category", "select", { options: ["Frontend", "Backend", "Database", "Cloud & DevOps", "AI & ML", "Mobile", "Other"], order: 1 }),
      f("websiteUrl", "Official website URL", "url", { order: 2 }),
      f("logoUrl", "Technology logo", "image", { order: 3 }),
    ],
  },
  documentation: {
    name: "Developer Documentation",
    fields: [
      f("title", "Document title", "text", { required: true, localized: true, order: 0 }),
      f("slug", "Slug", "text", { order: 1 }),
      f("category", "Category", "text", { localized: true, order: 2 }),
      f("summary", "Summary", "multiline", { localized: true, order: 3 }),
      f("content", "Documentation body", "rich_text", { localized: true, order: 4 }),
      f("version", "Version", "text", { order: 5 }),
    ],
  },
  team: {
    name: "Team",
    fields: [
      f("name", "Full name", "text", { required: true, localized: true, order: 0 }),
      f("designation", "Designation / Role", "text", { required: true, localized: true, order: 1 }),
      f("bio", "Biography", "rich_text", { localized: true, order: 2 }),
      f("imageUrl", "Profile image", "image", { order: 3 }),
      f("linkedinUrl", "LinkedIn URL", "url", { order: 4 }),
      f("email", "Work email", "email", { order: 5 }),
    ],
  },
  testimonials: {
    name: "Testimonials",
    fields: [
      f("customerName", "Customer name", "text", { required: true, localized: true, order: 0 }),
      f("designation", "Designation / Company", "text", { localized: true, order: 1 }),
      f("review", "Review", "multiline", { required: true, localized: true, order: 2 }),
      f("rating", "Rating (1-5)", "number", { order: 3 }),
      f("imageUrl", "Customer photo", "image", { order: 4 }),
    ],
  },
  faq: {
    name: "FAQ",
    fields: [
      f("question", "Question", "text", { required: true, localized: true, order: 0 }),
      f("answer", "Answer", "rich_text", { required: true, localized: true, order: 1 }),
      f("category", "Category", "text", { localized: true, order: 2 }),
    ],
  },
  doctors: {
    name: "Doctors",
    fields: [
      f("name", "Doctor name", "text", { required: true, localized: true, order: 0 }),
      f("specialty", "Specialty", "text", { required: true, localized: true, order: 1 }),
      f("credentials", "Credentials", "text", { order: 2 }),
      f("bio", "Biography", "multiline", { localized: true, order: 3 }),
      f("appointmentUrl", "Appointment URL", "url", { order: 4 }),
      f("imageUrl", "Profile photo", "image", { order: 5 }),
    ],
  },
  treatments: {
    name: "Treatments",
    fields: [
      f("name", "Treatment name", "text", { required: true, localized: true, order: 0 }),
      f("category", "Department / Category", "text", { localized: true, order: 1 }),
      f("duration", "Typical duration", "text", { order: 2 }),
      f("description", "Description", "rich_text", { localized: true, order: 3 }),
      f("imageUrl", "Image", "image", { order: 4 }),
    ],
  },
  "menu-items": {
    name: "Menu Items",
    fields: [
      f("name", "Dish name", "text", { required: true, localized: true, order: 0 }),
      f("category", "Category", "text", { localized: true, order: 1 }),
      f("price", "Price", "number", { required: true, order: 2 }),
      f("vegetarian", "Vegetarian", "boolean", { order: 3 }),
      f("description", "Ingredients & description", "multiline", { localized: true, order: 4 }),
      f("imageUrl", "Dish photo", "image", { order: 5 }),
    ],
  },
  rooms: {
    name: "Rooms",
    fields: [
      f("name", "Room name", "text", { required: true, localized: true, order: 0 }),
      f("category", "Room category", "text", { localized: true, order: 1 }),
      f("pricePerNight", "Price per night", "number", { order: 2 }),
      f("maxGuests", "Max guests", "number", { order: 3 }),
      f("description", "Room details", "rich_text", { localized: true, order: 4 }),
      f("imageUrl", "Room photo", "image", { order: 5 }),
    ],
  },
  products: {
    name: "Products",
    fields: [
      f("name", "Product name", "text", { required: true, localized: true, order: 0 }),
      f("sku", "SKU", "text", { order: 1 }),
      f("price", "Price", "number", { required: true, order: 2 }),
      f("inStock", "In stock", "boolean", { order: 3 }),
      f("description", "Description", "rich_text", { localized: true, order: 4 }),
      f("imageUrl", "Product image", "image", { order: 5 }),
    ],
  },
  courses: {
    name: "Courses",
    fields: [
      f("name", "Course name", "text", { required: true, localized: true, order: 0 }),
      f("level", "Level", "select", { options: ["Primary", "Secondary", "Undergraduate", "Postgraduate"], order: 1 }),
      f("duration", "Duration", "text", { order: 2 }),
      f("description", "Syllabus overview", "rich_text", { localized: true, order: 3 }),
      f("imageUrl", "Course image", "image", { order: 4 }),
    ],
  },
  faculty: {
    name: "Faculty",
    fields: [
      f("name", "Faculty name", "text", { required: true, localized: true, order: 0 }),
      f("designation", "Designation", "text", { required: true, localized: true, order: 1 }),
      f("department", "Department", "text", { localized: true, order: 2 }),
      f("bio", "Biography", "multiline", { localized: true, order: 3 }),
      f("imageUrl", "Photo", "image", { order: 4 }),
    ],
  },
};

const titleCase = (value) =>
  value.replace(/[-_]/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());

const defaultCollectionFields = () => [
  f("name", "Name", "text", { required: true, localized: true, order: 0 }),
  f("slug", "Slug", "text", { order: 1 }),
  f("shortDescription", "Short description", "multiline", { localized: true, order: 2 }),
  f("description", "Description", "rich_text", { localized: true, order: 3 }),
  f("imageUrl", "Image", "image", { order: 4 }),
];

const TEMPLATE_MODULES = {
  "corporate-it": ["about", "branding", "contact", "services", "solutions", "portfolio", "technologies", "documentation", "team", "testimonials", "faq"],
  restaurant: ["about", "branding", "contact", "opening-hours", "menu-categories", "menu-items", "offers", "reservations", "gallery"],
  "hotel-resort": ["about", "branding", "contact", "room-categories", "rooms", "amenities", "facilities", "dining", "packages", "gallery"],
  bakery: ["about", "branding", "contact", "product-categories", "products", "flavours", "offers", "gallery"],
  "hospital-clinic": ["about", "branding", "contact", "emergency", "consultation", "departments", "doctors", "treatments", "health-packages", "facilities"],
  "school-college": ["about", "branding", "contact", "admissions", "academic-calendar", "faculty", "courses", "facilities", "events", "notices", "gallery"],
  ecommerce: ["about", "branding", "contact", "categories", "products", "offers", "brands", "reviews", "faq"],
  "real-estate": ["about", "branding", "contact", "property-categories", "properties", "amenities", "agents", "offers"],
  "salon-spa": ["about", "branding", "contact", "services", "stylists", "packages", "offers", "gallery", "appointments"],
  "gym-fitness": ["about", "branding", "contact", "programs", "trainers", "memberships", "facilities", "offers"],
  "travel-tourism": ["about", "branding", "contact", "destinations", "packages", "itineraries", "offers", "gallery"],
  "wedding-events": ["about", "branding", "contact", "services", "packages", "venues", "gallery", "testimonials"],
  automobile: ["about", "branding", "contact", "vehicles", "services", "parts", "offers", "dealers"],
  jewellery: ["about", "branding", "contact", "collections", "products", "offers", "custom-orders", "stores"],
  construction: ["about", "branding", "contact", "services", "projects", "capabilities", "team", "testimonials"],
  custom: ["about", "branding", "contact", "services", "projects", "testimonials", "faq"],
};

function buildModuleDefinitions(moduleKeys) {
  return moduleKeys.map((moduleKey, sortOrder) => {
    const singleton = SINGLETON_SCHEMAS[moduleKey];
    if (singleton) {
      return {
        moduleKey,
        name: singleton.name,
        description: singleton.description,
        kind: "SINGLETON",
        schemaVersion: 2,
        fields: singleton.fields,
        sortOrder,
      };
    }
    const collection = COLLECTION_SCHEMAS[moduleKey];
    const name = collection?.name || titleCase(moduleKey);
    return {
      moduleKey,
      name,
      description: `Manage ${name.toLowerCase()}.`,
      kind: "COLLECTION",
      schemaVersion: 2,
      fields: collection?.fields || defaultCollectionFields(),
      sortOrder,
    };
  });
}

export class EnhanceWebsiteCmsSchemas1730003200000 {
  name = "EnhanceWebsiteCmsSchemas1730003200000";

  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE website_content_entries ADD COLUMN IF NOT EXISTS is_singleton boolean NOT NULL DEFAULT false;
      ALTER TABLE website_content_entries ADD COLUMN IF NOT EXISTS published_name varchar(255);
      ALTER TABLE website_content_entries ADD COLUMN IF NOT EXISTS published_content jsonb;
      ALTER TABLE website_content_entries ADD COLUMN IF NOT EXISTS published_visible boolean;
      ALTER TABLE website_content_entries ADD COLUMN IF NOT EXISTS has_unpublished_changes boolean NOT NULL DEFAULT false;

      UPDATE website_content_entries
      SET published_name = name,
          published_content = content,
          published_visible = visible
      WHERE status = 'PUBLISHED' AND published_content IS NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_WEBSITE_CONTENT_SINGLETON"
      ON website_content_entries(website_id, collection)
      WHERE is_singleton = true;
    `);

    for (const [slug, moduleKeys] of Object.entries(TEMPLATE_MODULES)) {
      const definitions = buildModuleDefinitions(moduleKeys);
      await queryRunner.query(
        `UPDATE website_templates SET module_definitions = $1::jsonb, version = version + 1, updated_at = NOW() WHERE slug = $2`,
        [JSON.stringify(definitions), slug],
      );
    }
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_WEBSITE_CONTENT_SINGLETON";
      ALTER TABLE website_content_entries
        DROP COLUMN IF EXISTS has_unpublished_changes,
        DROP COLUMN IF EXISTS published_visible,
        DROP COLUMN IF EXISTS published_content,
        DROP COLUMN IF EXISTS published_name,
        DROP COLUMN IF EXISTS is_singleton;
    `);
  }
}
