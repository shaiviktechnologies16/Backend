import { EntitySchema } from "typeorm";

export const QuotationClientOrmEntity = new EntitySchema({
  name: "QuotationClient",
  tableName: "quotation_clients",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    companyName: { name: "company_name", type: "varchar", length: 255 },
    contactPerson: { name: "contact_person", type: "varchar", length: 255, nullable: true },
    email: { type: "varchar", length: 255, nullable: true },
    phone: { type: "varchar", length: 80, nullable: true },
    billingAddress: { name: "billing_address", type: "text", nullable: true },
    gstin: { type: "varchar", length: 30, nullable: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
    updatedAt: { name: "updated_at", type: "timestamp", updateDate: true },
  },
});
