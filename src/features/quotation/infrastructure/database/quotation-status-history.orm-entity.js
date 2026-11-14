import { EntitySchema } from "typeorm";

export const QuotationStatusHistoryOrmEntity = new EntitySchema({
  name: "QuotationStatusHistory",
  tableName: "quotation_status_history",
  columns: {
    id: { type: "uuid", primary: true, generated: "uuid" },
    quotationId: { name: "quotation_id", type: "uuid" },
    fromStatus: { name: "from_status", type: "varchar", length: 20, nullable: true },
    toStatus: { name: "to_status", type: "varchar", length: 20 },
    changedBy: { name: "changed_by", type: "uuid", nullable: true },
    note: { type: "varchar", length: 500, nullable: true },
    createdAt: { name: "created_at", type: "timestamp", createDate: true },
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
