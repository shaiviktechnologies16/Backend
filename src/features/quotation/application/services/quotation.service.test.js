import test from "node:test";
import assert from "node:assert/strict";
import { QuotationService } from "./quotation.service.js";

const clone = (value) => structuredClone(value);

class MemoryDataSource {
  constructor() {
    this.quotes = new Map();
    this.clients = new Map();
    this.items = new Map();
    this.milestones = new Map();
    this.history = new Map();
    this.counters = new Map();
  }

  transaction(callback) { return callback({ query: this.query.bind(this) }); }

  async query(sql, params = []) {
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
    if (normalized.startsWith("select id, status from quotations")) {
      return [...this.quotes.values()]
        .filter((quote) => !quote.deleted_at && ["DRAFT", "SENT"].includes(quote.status) && quote.valid_until < new Date().toISOString().slice(0, 10))
        .slice(0, 500)
        .map(({ id, status }) => ({ id, status }));
    }
    if (normalized.startsWith("insert into quotation_number_counters")) {
      const year = Number(params[0]);
      const lastNumber = (this.counters.get(year) || 0) + 1;
      this.counters.set(year, lastNumber);
      return [{ last_number: lastNumber }];
    }
    if (normalized.startsWith("update quotation_clients")) {
      const client = this.clients.get(params[0]);
      if (!client) return [];
      Object.assign(client, { company_name: params[1], contact_person: params[2], email: params[3], phone: params[4], billing_address: params[5], gstin: params[6] });
      return [{ id: client.id }];
    }
    if (normalized.startsWith("insert into quotation_clients")) {
      const client = { id: params[0]?.id || `client-${this.clients.size + 1}`, company_name: params[0], contact_person: params[1], email: params[2], phone: params[3], billing_address: params[4], gstin: params[5] };
      this.clients.set(client.id, client);
      return [{ id: client.id }];
    }
    if (normalized.startsWith("insert into quotations (")) {
      const id = `quote-${this.quotes.size + 1}`;
      this.quotes.set(id, {
        id, quotation_number: params[0], status: "DRAFT", quotation_date: params[1], valid_until: params[2], project_title: params[3],
        project_description: params[4], project_category: params[5], currency: params[6], delivery_timeline: params[7],
        company_details: JSON.parse(params[8]), client_id: params[9], client_snapshot: JSON.parse(params[10]),
        project_scope: JSON.parse(params[11]), discount_type: params[12], discount_value: params[13], discount_label: params[14],
        tax_rate: params[15], subtotal: params[16], discount_amount: params[17], tax_amount: params[18], total_amount: params[19],
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      });
      this.items.set(id, []); this.milestones.set(id, []); this.history.set(id, []);
      return [{ id }];
    }
    if (normalized.startsWith("insert into quotation_items")) {
      const rows = this.items.get(params[0]) || [];
      rows.push({ id: `item-${rows.length + 1}`, position: params[1], serviceName: params[2], description: params[3], quantity: params[4], unitPrice: params[5], amount: params[6] });
      this.items.set(params[0], rows); return [];
    }
    if (normalized.startsWith("insert into quotation_payment_milestones")) {
      const rows = this.milestones.get(params[0]) || [];
      rows.push({ id: `milestone-${rows.length + 1}`, position: params[1], label: params[2], paymentType: params[3], percentage: params[4], amount: params[5] });
      this.milestones.set(params[0], rows); return [];
    }
    if (normalized.startsWith("insert into quotation_status_history")) {
      const rows = this.history.get(params[0]) || [];
      const initial = normalized.includes("values ($1, null, 'draft'");
      rows.push({ id: `history-${rows.length + 1}`, fromStatus: initial ? null : params[1], toStatus: initial ? "DRAFT" : params[2], changedBy: initial ? params[1] : params[3], note: initial ? "Quotation created" : params[4], createdAt: new Date().toISOString() });
      this.history.set(params[0], rows); return [];
    }
    if (normalized.startsWith("select q.* from quotations")) {
      const quote = this.quotes.get(params[0]);
      return quote && (!normalized.includes("deleted_at is null") || !quote.deleted_at) ? [clone(quote)] : [];
    }
    if (normalized.startsWith("select id, service_name as")) return clone(this.items.get(params[0]) || []);
    if (normalized.startsWith("select id, label, payment_type as")) return clone(this.milestones.get(params[0]) || []);
    if (normalized.startsWith("select id, from_status as")) return clone(this.history.get(params[0]) || []);
    if (normalized.startsWith("select status from quotations")) {
      const quote = this.quotes.get(params[0]); return quote && !quote.deleted_at ? [{ status: quote.status }] : [];
    }
    if (normalized.startsWith("update quotations set quotation_date")) {
      const quote = this.quotes.get(params[0]);
      Object.assign(quote, { quotation_date: params[1], valid_until: params[2], project_title: params[3], project_description: params[4], project_category: params[5], currency: params[6], delivery_timeline: params[7], company_details: JSON.parse(params[8]), client_id: params[9], client_snapshot: JSON.parse(params[10]), project_scope: JSON.parse(params[11]), discount_type: params[12], discount_value: params[13], discount_label: params[14], tax_rate: params[15], subtotal: params[16], discount_amount: params[17], tax_amount: params[18], total_amount: params[19] });
      return [];
    }
    if (normalized.startsWith("delete from quotation_items")) { this.items.set(params[0], []); return []; }
    if (normalized.startsWith("delete from quotation_payment_milestones")) { this.milestones.set(params[0], []); return []; }
    if (normalized.startsWith("update quotations set status")) {
      const quote = this.quotes.get(params[0]); quote.status = params[1]; quote.updated_at = new Date().toISOString(); quote[params[1] === "SENT" ? "sent_at" : params[1] === "ACCEPTED" ? "accepted_at" : "rejected_at"] = quote.updated_at;
      return [];
    }
    if (normalized.startsWith("update quotations set deleted_at")) {
      const quote = this.quotes.get(params[0]);
      if (!quote || quote.deleted_at) return [];
      quote.deleted_at = new Date().toISOString(); quote.deleted_by = params[1]; return [{ id: quote.id }];
    }
    throw new Error(`Unexpected query in test double: ${normalized}`);
  }
}

const payload = () => ({
  quotationDate: "2026-11-05", validUntil: "2026-12-05", projectTitle: "Business website", projectDescription: "Website project", projectCategory: "Business website", currency: "INR", deliveryTimeline: "4 weeks",
  companyDetails: { companyName: "Shaivik Technologies", address: "Hyderabad", phone: "", email: "", website: "", gstin: "", authorizedSignatory: "Shaivik Technologies" },
  client: { companyName: "Example Client", contactPerson: "A. Client", email: "client@example.com", phone: "", billingAddress: "Hyderabad", gstin: "" },
  projectScope: { overview: "A business website", scopeOfWork: "Design and build", websitePages: ["Home"], includedFeatures: [], technologyStack: [], deliverables: "Website", developmentTimeline: "4 weeks", clientResponsibilities: "Provide content", exclusions: "Hosting", supportAndMaintenance: "30-day defect support", termsAndConditions: "Written approval required" },
  items: [{ serviceName: "Website design and development", description: "Responsive site", quantity: "1", unitPrice: "24999.00" }], discountType: "PERCENTAGE", discountValue: "50", discountLabel: "Inaugural discount", taxRate: "0",
  milestones: [{ label: "Confirmation", paymentType: "PERCENTAGE", percentage: "50" }, { label: "Approval", paymentType: "PERCENTAGE", percentage: "30" }, { label: "Handover", paymentType: "PERCENTAGE", percentage: "20" }],
});

test("supports creating, editing, duplicating, and deleting quotations", async () => {
  const dataSource = new MemoryDataSource();
  const service = new QuotationService({ dataSource, pdfGenerator: {}, getPlatformConfigUseCase: null });
  const created = await service.create(payload(), "admin-1");
  assert.equal(created.quotationNumber, "ST-Q-2026-0001");
  assert.equal(created.totalAmount, "12499.50");
  assert.equal(created.client.companyName, "Example Client");

  const edited = await service.update(created.id, { ...payload(), projectTitle: "Revised business website", discountType: "NONE", discountValue: "0" }, "admin-1");
  assert.equal(edited.projectTitle, "Revised business website");
  assert.equal(edited.totalAmount, "24999.00");

  const duplicateSource = dataSource.quotes.get(created.id);
  duplicateSource.discount_type = "PERCENTAGE";
  duplicateSource.discount_value = "45.5000";
  duplicateSource.tax_rate = "0.0000";
  dataSource.milestones.get(created.id)[0].percentage = "50.0000";
  const duplicate = await service.duplicate(created.id, "admin-1");
  assert.equal(duplicate.quotationNumber, "ST-Q-2026-0002");
  assert.equal(duplicate.status, "DRAFT");
  assert.equal(duplicate.projectTitle, "Revised business website");
  assert.equal(duplicate.discountValue, "45.50");
  assert.equal(duplicate.taxRate, "0.00");
  assert.equal(duplicate.milestones[0].percentage, "50.00");

  assert.deepEqual(await service.remove(created.id, "admin-1"), { id: created.id, deleted: true });
  await assert.rejects(service.get(created.id), { errorCode: "QUOTATION_NOT_FOUND" });
});

test("preserves long scope entries and more than 100 lines", async () => {
  const dataSource = new MemoryDataSource();
  const service = new QuotationService({ dataSource, pdfGenerator: {}, getPlatformConfigUseCase: null });
  const pages = Array.from({ length: 101 }, (_, index) => `Page ${index + 1}: ${"Detailed scope text ".repeat(20)}`);
  const longFeature = "Included feature details ".repeat(24);
  const source = payload();
  const quote = await service.create({
    ...source,
    projectScope: {
      ...source.projectScope,
      websitePages: pages,
      includedFeatures: [longFeature],
      technologyStack: [longFeature],
    },
  }, "admin-1");

  assert.equal(quote.projectScope.websitePages.length, 101);
  assert.equal(quote.projectScope.websitePages[0], pages[0].trim());
  assert.equal(quote.projectScope.includedFeatures[0], longFeature.trim());
  assert.equal(quote.projectScope.technologyStack[0], longFeature.trim());
});

test("records valid status transitions and leaves accepted quotations unchanged by expiry", async () => {
  const dataSource = new MemoryDataSource();
  const service = new QuotationService({ dataSource, pdfGenerator: {}, getPlatformConfigUseCase: null });
  const quote = await service.create(payload(), "admin-1");
  const sent = await service.changeStatus(quote.id, { status: "SENT" }, "admin-1");
  assert.equal(sent.status, "SENT");
  const accepted = await service.changeStatus(quote.id, { status: "ACCEPTED" }, "admin-1");
  assert.equal(accepted.status, "ACCEPTED");
  const row = dataSource.quotes.get(quote.id);
  row.valid_until = "2020-01-01";
  assert.equal((await service.get(quote.id)).status, "ACCEPTED");
  assert.deepEqual(dataSource.history.get(quote.id).map((item) => item.toStatus), ["DRAFT", "SENT", "ACCEPTED"]);
  await assert.rejects(service.changeStatus(quote.id, { status: "REJECTED" }, "admin-1"), { errorCode: "INVALID_QUOTATION_STATUS_TRANSITION" });
});
