import { EntitySchema } from "typeorm";

export const QuotationPaymentMilestoneOrmEntity = new EntitySchema({
  name: "QuotationPaymentMilestone",
  tableName: "quotation_payment_milestones",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    quotationId: { name: "quotation_id", type: "uuid" },
    position: { type: "integer" },
    label: { type: "varchar", length: 255 },
    paymentType: { name: "payment_type", type: "varchar", length: 12 },
    percentage: { type: "numeric", precision: 7, scale: 4, nullable: true },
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
