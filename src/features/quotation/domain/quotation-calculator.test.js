import test from "node:test";
import assert from "node:assert/strict";
import { calculateQuotation } from "./quotation-calculator.js";

test("rounds INR percentage milestones up to ₹500 and balances the final payment", () => {
  const quotation = calculateQuotation({
    currency: "INR",
    items: [{ serviceName: "Business website", quantity: "1", unitPrice: "24999.00" }],
    discountType: "PERCENTAGE",
    discountValue: "50",
    discountLabel: "Special inaugural client discount",
    taxRate: "0",
    milestones: [
      { label: "Project confirmation", paymentType: "PERCENTAGE", percentage: "50" },
      { label: "Development approval", paymentType: "PERCENTAGE", percentage: "30" },
      { label: "Final handover", paymentType: "PERCENTAGE", percentage: "20" },
    ],
  });

  assert.equal(quotation.subtotal, "24999.00");
  assert.equal(quotation.discountAmount, "12499.50");
  assert.equal(quotation.totalAmount, "12499.50");
  assert.deepEqual(quotation.milestones.map((milestone) => milestone.amount), ["6500.00", "4000.00", "1999.50"]);
  assert.equal(quotation.milestones.reduce((sum, milestone) => sum + Number(milestone.amount), 0), 12499.5);
});

test("keeps non-INR percentage milestones exact", () => {
  const quotation = calculateQuotation({
    currency: "USD",
    items: [{ serviceName: "Design", quantity: "1", unitPrice: "12499.50" }],
    discountType: "NONE",
    discountValue: "0",
    taxRate: "0",
    milestones: [
      { label: "Start", paymentType: "PERCENTAGE", percentage: "50" },
      { label: "Development", paymentType: "PERCENTAGE", percentage: "30" },
      { label: "Finish", paymentType: "PERCENTAGE", percentage: "20" },
    ],
  });

  assert.deepEqual(quotation.milestones.map((milestone) => milestone.amount), ["6249.75", "3749.85", "2499.90"]);
});

test("rejects discounts above the subtotal and percentage milestones that do not total 100", () => {
  const base = {
    items: [{ serviceName: "Design", quantity: "1", unitPrice: "100.00" }],
    taxRate: "0",
    milestones: [{ label: "All", paymentType: "PERCENTAGE", percentage: "100" }],
  };

  assert.throws(() => calculateQuotation({ ...base, discountType: "FIXED", discountValue: "100.01" }), { errorCode: "INVALID_DISCOUNT" });
  assert.throws(() => calculateQuotation({ ...base, discountType: "NONE", discountValue: "0", milestones: [{ label: "Half", paymentType: "PERCENTAGE", percentage: "50" }] }), { errorCode: "MILESTONE_PERCENTAGES_MUST_TOTAL_100" });
});
