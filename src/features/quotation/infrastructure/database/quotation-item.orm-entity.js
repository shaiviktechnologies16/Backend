import { EntitySchema } from "typeorm";

export const QuotationItemOrmEntity = new EntitySchema({
  name: "QuotationItem",
  tableName: "quotation_items",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    quotationId: { name: "quotation_id", type: "uuid" },
    position: { type: "integer" },
    serviceName: { name: "service_name", type: "varchar", length: 255 },
    description: { type: "text", nullable: true },
    quantity: { type: "numeric", precision: 12, scale: 3 },
    unitPrice: { name: "unit_price", type: "numeric", precision: 14, scale: 2 },
    amount: { type: "numeric", precision: 14, scale: 2 },
  },
  relations: {
    quotation: {
      type: "many-to-one",
      target: "Quotation",
      joinColumn: { name: "quotation_id" },
      onDelete: "CASCADE",
    },
  },
});
