import { EntitySchema } from "typeorm";

export const PaymentMerchantOrmEntity = new EntitySchema({
  name: "PaymentMerchant",
  tableName: "payment_merchants",
  columns: {
    id: {
      primary: true,
      type: "uuid",
      generated: "uuid",
    },
    merchantCode: {
      type: "varchar",
      length: 64,
      unique: true,
      name: "merchant_code",
    },
    organizationId: {
      type: "uuid",
      nullable: true,
      name: "organization_id",
    },
    name: {
      type: "varchar",
      length: 180,
    },
    displayName: {
      type: "varchar",
      length: 180,
      nullable: true,
      name: "display_name",
    },
    logoUrl: {
      type: "text",
      nullable: true,
      name: "logo_url",
    },
    email: {
      type: "varchar",
      length: 255,
      nullable: true,
    },
    phone: {
      type: "varchar",
      length: 40,
      nullable: true,
    },
    websiteUrl: {
      type: "text",
      nullable: true,
      name: "website_url",
    },
    status: {
      type: "varchar",
      length: 30,
      default: "ACTIVE",
    },
    metadata: {
      type: "jsonb",
      nullable: true,
    },
    createdAt: {
      type: "timestamp",
      createDate: true,
      name: "created_at",
    },
    updatedAt: {
      type: "timestamp",
      updateDate: true,
      name: "updated_at",
    },
  },
});
