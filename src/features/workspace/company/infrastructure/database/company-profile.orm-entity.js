import { EntitySchema } from "typeorm";

export const CompanyProfileOrmEntity = new EntitySchema({
  name: "CompanyProfile",
  tableName: "company_profiles",

  columns: {
    id: {
      type: "uuid",
      primary: true,
      generated: "uuid",
    },

    organizationId: {
      name: "organization_id",
      type: "uuid",
      unique: true,
    },

    companyName: {
      name: "company_name",
      type: "varchar",
      length: 255,
    },

    logo: {
      type: "text",
      nullable: true,
    },

    coverImage: {
      name: "cover_image",
      type: "text",
      nullable: true,
    },

    tagline: {
      type: "varchar",
      length: 255,
      nullable: true,
    },

    website: {
      type: "varchar",
      length: 255,
      nullable: true,
    },

    description: {
      type: "text",
      nullable: true,
    },

    email: {
      type: "varchar",
      length: 255,
      nullable: true,
    },

    phone: {
      type: "varchar",
      length: 50,
      nullable: true,
    },

    alternatePhone: {
      name: "alternate_phone",
      type: "varchar",
      length: 50,
      nullable: true,
    },

    street: {
      type: "varchar",
      length: 255,
      nullable: true,
    },

    area: {
      type: "varchar",
      length: 255,
      nullable: true,
    },

    city: {
      type: "varchar",
      length: 100,
      nullable: true,
    },

    state: {
      type: "varchar",
      length: 100,
      nullable: true,
    },

    country: {
      type: "varchar",
      length: 100,
      nullable: true,
    },

    postalCode: {
      name: "postal_code",
      type: "varchar",
      length: 20,
      nullable: true,
    },

    industry: {
      type: "varchar",
      length: 150,
      nullable: true,
    },

    companySize: {
      name: "company_size",
      type: "varchar",
      length: 50,
      nullable: true,
    },

    foundedYear: {
      name: "founded_year",
      type: "integer",
      nullable: true,
    },

    businessType: {
      name: "business_type",
      type: "varchar",
      length: 100,
      nullable: true,
    },

    timezone: {
      type: "varchar",
      length: 100,
      nullable: true,
    },

    currency: {
      type: "varchar",
      length: 10,
      nullable: true,
    },

    language: {
      type: "varchar",
      length: 20,
      nullable: true,
    },

    linkedin: {
      type: "varchar",
      length: 500,
      nullable: true,
    },

    twitter: {
      type: "varchar",
      length: 500,
      nullable: true,
    },

    instagram: {
      type: "varchar",
      length: 500,
      nullable: true,
    },

    facebook: {
      type: "varchar",
      length: 500,
      nullable: true,
    },

    youtube: {
      type: "varchar",
      length: 500,
      nullable: true,
    },

    primaryColor: {
      name: "primary_color",
      type: "varchar",
      length: 20,
      nullable: true,
    },

    secondaryColor: {
      name: "secondary_color",
      type: "varchar",
      length: 20,
      nullable: true,
    },

    accentColor: {
      name: "accent_color",
      type: "varchar",
      length: 20,
      nullable: true,
    },

    loginHeadlineLine1: { name: "login_headline_line1", type: "varchar", length: 255, nullable: true },
    loginHeadlineLine2: { name: "login_headline_line2", type: "varchar", length: 255, nullable: true },
    loginHeadlineHighlight: { name: "login_headline_highlight", type: "varchar", length: 255, nullable: true },
    loginDescription: { name: "login_description", type: "text", nullable: true },
    loginFeature1Title: { name: "login_feature1_title", type: "varchar", length: 255, nullable: true },
    loginFeature1Subtitle: { name: "login_feature1_subtitle", type: "varchar", length: 255, nullable: true },
    loginFeature2Title: { name: "login_feature2_title", type: "varchar", length: 255, nullable: true },
    loginFeature2Subtitle: { name: "login_feature2_subtitle", type: "varchar", length: 255, nullable: true },
    loginFeature3Title: { name: "login_feature3_title", type: "varchar", length: 255, nullable: true },
    loginFeature3Subtitle: { name: "login_feature3_subtitle", type: "varchar", length: 255, nullable: true },
    loginFeature1Icon: { name: "login_feature1_icon", type: "varchar", length: 50, nullable: true },
    loginFeature2Icon: { name: "login_feature2_icon", type: "varchar", length: 50, nullable: true },
    loginFeature3Icon: { name: "login_feature3_icon", type: "varchar", length: 50, nullable: true },
    loginCopyright: { name: "login_copyright", type: "varchar", length: 255, nullable: true },

    createdAt: {
      name: "created_at",
      type: "timestamp",
      createDate: true,
    },

    updatedAt: {
      name: "updated_at",
      type: "timestamp",
      updateDate: true,
    },
  },
});
