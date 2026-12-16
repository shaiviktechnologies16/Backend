import { AppError } from "../../../../common/errors/AppError.js";
import { normalizeWhatsAppPhone } from "../../../../common/utils/normalize-whatsapp-phone.js";
import { calculateQuotation } from "../../domain/quotation-calculator.js";

const ALLOWED_STATUSES = new Set([
  "DRAFT",
  "SENT",
  "ACCEPTED",
  "REJECTED",
  "EXPIRED",
]);
const SORT_COLUMNS = {
  quotationDate: "q.quotation_date",
  quotationNumber: "q.quotation_number",
  projectTitle: "q.project_title",
  totalAmount: "q.total_amount",
  validUntil: "q.valid_until",
  createdAt: "q.created_at",
  status: "q.status",
};

const COMPANY_DEFAULTS = {
  companyName: "Shaivik Technologies",
  address: "Plot 192 BDL, Hyderabad, Telangana, India",
  phone: "+91 7981742294",
  email: "support@shaiviktechnologies.in",
  website: "www.shaiviktechnologies.in",
  gstin: "",
  authorizedSignatory: "Shaivik Technologies",
  logo: null,
};

function formatDate(value) {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function cleanText(value, maxLength = 8000) {
  return String(value ?? "")
    .trim()
    .slice(0, maxLength);
}

function normalizeDatabaseDecimal(value, scale = 2) {
  const text = String(value ?? "0");
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  const [whole, fraction] = text.split(".");
  if (fraction === undefined || fraction.length <= scale) return text;
  const keptFraction = fraction.slice(0, scale);
  const padding = fraction.slice(scale);
  if (!/^0+$/.test(padding)) return text;
  return keptFraction ? `${whole}.${keptFraction}` : whole;
}

function normalizeStringList(value) {
  return Array.isArray(value)
    ? value.map((item) => String(item ?? "").trim()).filter(Boolean)
    : [];
}

function mapQuotationRow(row, extras = {}) {
  const client =
    row.client_snapshot && typeof row.client_snapshot === "string"
      ? JSON.parse(row.client_snapshot)
      : row.client_snapshot || {};
  const companyDetails =
    row.company_details && typeof row.company_details === "string"
      ? JSON.parse(row.company_details)
      : row.company_details || {};
  const projectScope =
    row.project_scope && typeof row.project_scope === "string"
      ? JSON.parse(row.project_scope)
      : row.project_scope || {};

  return {
    id: row.id,
    quotationNumber: row.quotation_number,
    status: row.status,
    quotationDate: formatDate(row.quotation_date),
    validUntil: formatDate(row.valid_until),
    projectTitle: row.project_title,
    projectDescription: row.project_description || "",
    projectCategory: row.project_category || "",
    currency: row.currency || "INR",
    deliveryTimeline: row.delivery_timeline || "",
    companyDetails,
    clientId: row.client_id || client.id || null,
    client,
    projectScope,
    discountType: row.discount_type || "NONE",
    discountValue: normalizeDatabaseDecimal(row.discount_value),
    discountLabel: row.discount_label || "",
    taxRate: normalizeDatabaseDecimal(row.tax_rate),
    subtotal: String(row.subtotal ?? "0.00"),
    discountAmount: String(row.discount_amount ?? "0.00"),
    taxAmount: String(row.tax_amount ?? "0.00"),
    totalAmount: String(row.total_amount ?? "0.00"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sentAt: row.sent_at,
    acceptedAt: row.accepted_at,
    rejectedAt: row.rejected_at,
    ...extras,
  };
}

export class QuotationService {
  constructor({
    dataSource,
    pdfGenerator,
    getPlatformConfigUseCase,
    quotationInvoiceService = null,
  }) {
    this.dataSource = dataSource;
    this.pdfGenerator = pdfGenerator;
    this.getPlatformConfigUseCase = getPlatformConfigUseCase;
    this.quotationInvoiceService = quotationInvoiceService;
  }

  async getCompanyProfile() {
    const keys = [
      "PLATFORM_COMPANY_NAME",
      "PLATFORM_COMPANY_ADDRESS",
      "PLATFORM_COMPANY_PHONE",
      "PLATFORM_COMPANY_EMAIL",
      "PLATFORM_COMPANY_WEBSITE",
      "PLATFORM_COMPANY_GSTIN",
      "PLATFORM_AUTHORIZED_SIGNATORY",
      "PLATFORM_LOGO",
      "PLATFORM_NAME",
    ];
    const values = await Promise.all(
      keys.map((key) => this.getPlatformConfigUseCase?.getValue(key) ?? null),
    );
    const config = Object.fromEntries(
      keys.map((key, index) => [key, values[index]]),
    );
    const platformName =
      config.PLATFORM_NAME && config.PLATFORM_NAME !== "Admin Platform"
        ? config.PLATFORM_NAME
        : null;

    return {
      companyName:
        config.PLATFORM_COMPANY_NAME ||
        platformName ||
        COMPANY_DEFAULTS.companyName,
      address: config.PLATFORM_COMPANY_ADDRESS || COMPANY_DEFAULTS.address,
      phone: config.PLATFORM_COMPANY_PHONE || COMPANY_DEFAULTS.phone,
      email: config.PLATFORM_COMPANY_EMAIL || COMPANY_DEFAULTS.email,
      website: config.PLATFORM_COMPANY_WEBSITE || COMPANY_DEFAULTS.website,
      gstin: config.PLATFORM_COMPANY_GSTIN || COMPANY_DEFAULTS.gstin,
      authorizedSignatory:
        config.PLATFORM_AUTHORIZED_SIGNATORY ||
        COMPANY_DEFAULTS.authorizedSignatory,
      logo: config.PLATFORM_LOGO || COMPANY_DEFAULTS.logo,
    };
  }

  normalizePayload(input, companyFallback) {
    const quotationDate = formatDate(input.quotationDate);
    const validUntil = formatDate(input.validUntil);
    if (!quotationDate || !validUntil || validUntil < quotationDate) {
      throw new AppError(
        "The validity date must be on or after the quotation date.",
        400,
        "INVALID_QUOTATION_DATES",
      );
    }

    const currency = String(input.currency || "INR").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new AppError(
        "Currency must be a 3-letter ISO currency code.",
        400,
        "INVALID_QUOTATION_CURRENCY",
      );
    }

    const rawClientPhone = cleanText(input.client?.phone, 80);
    const normalizedClientPhone = normalizeWhatsAppPhone(rawClientPhone);
    const client = {
      id: input.client?.id || null,
      companyName: cleanText(input.client?.companyName, 255),
      contactPerson: cleanText(input.client?.contactPerson, 255),
      email: cleanText(input.client?.email, 255).toLowerCase(),
      phone: normalizedClientPhone.isValid ? normalizedClientPhone.e164 : rawClientPhone,
      billingAddress: cleanText(input.client?.billingAddress, 4000),
      gstin: cleanText(input.client?.gstin, 30),
    };
    if (!client.companyName) {
      throw new AppError(
        "Client or company name is required.",
        400,
        "CLIENT_NAME_REQUIRED",
      );
    }

    const sourceCompany = input.companyDetails || companyFallback;
    const companyDetails = {
      companyName: cleanText(
        sourceCompany?.companyName || COMPANY_DEFAULTS.companyName,
        255,
      ),
      address: cleanText(sourceCompany?.address, 2000),
      phone: cleanText(sourceCompany?.phone, 80),
      email: cleanText(sourceCompany?.email, 255),
      website: cleanText(sourceCompany?.website, 255),
      gstin: cleanText(sourceCompany?.gstin, 30),
      authorizedSignatory: cleanText(sourceCompany?.authorizedSignatory, 255),
      logo: cleanText(sourceCompany?.logo, 1000) || null,
    };

    const sourceScope = input.projectScope || {};
    const projectScope = {
      overview: cleanText(sourceScope.overview),
      scopeOfWork: cleanText(sourceScope.scopeOfWork),
      websitePages: normalizeStringList(sourceScope.websitePages),
      includedFeatures: normalizeStringList(sourceScope.includedFeatures),
      technologyStack: normalizeStringList(sourceScope.technologyStack),
      deliverables: cleanText(sourceScope.deliverables),
      developmentTimeline: cleanText(sourceScope.developmentTimeline),
      clientResponsibilities: cleanText(sourceScope.clientResponsibilities),
      exclusions: cleanText(sourceScope.exclusions),
      supportAndMaintenance: cleanText(sourceScope.supportAndMaintenance),
      termsAndConditions: cleanText(sourceScope.termsAndConditions, 12000),
    };

    const projectTitle = cleanText(input.projectTitle, 255);
    if (!projectTitle) {
      throw new AppError(
        "Project title is required.",
        400,
        "PROJECT_TITLE_REQUIRED",
      );
    }

    const calculated = calculateQuotation({
      items: input.items,
      discountType: input.discountType,
      discountValue: input.discountValue,
      discountLabel: input.discountLabel,
      taxRate: input.taxRate,
      currency,
      milestones: input.milestones,
    });

    return {
      quotationDate,
      validUntil,
      projectTitle,
      projectDescription: cleanText(input.projectDescription),
      projectCategory: cleanText(input.projectCategory, 100),
      currency,
      deliveryTimeline: cleanText(input.deliveryTimeline, 255),
      companyDetails,
      client,
      projectScope,
      ...calculated,
    };
  }

  async insertItemsAndMilestones(manager, quotationId, quotation) {
    for (const [position, item] of quotation.items.entries()) {
      await manager.query(
        `INSERT INTO quotation_items
         (quotation_id, position, service_name, description, quantity, unit_price, amount)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          quotationId,
          position,
          item.serviceName,
          item.description || null,
          item.quantity,
          item.unitPrice,
          item.amount,
        ],
      );
    }

    for (const [position, milestone] of quotation.milestones.entries()) {
      await manager.query(
        `INSERT INTO quotation_payment_milestones
         (quotation_id, position, label, payment_type, percentage, amount)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          quotationId,
          position,
          milestone.label,
          milestone.paymentType,
          milestone.percentage,
          milestone.amount,
        ],
      );
    }
  }

  async saveClient(manager, client) {
    const email = client.email || null;
    if (client.id) {
      const updated = await manager.query(
        `UPDATE quotation_clients
         SET company_name = $2, contact_person = $3, email = $4, phone = $5,
             billing_address = $6, gstin = $7, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING id`,
        [
          client.id,
          client.companyName,
          client.contactPerson || null,
          email,
          client.phone || null,
          client.billingAddress || null,
          client.gstin || null,
        ],
      );
      if (updated[0]) return updated[0].id;
    }

    const rows = await manager.query(
      `INSERT INTO quotation_clients
       (company_name, contact_person, email, phone, billing_address, gstin)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (email) DO UPDATE SET
         company_name = EXCLUDED.company_name,
         contact_person = EXCLUDED.contact_person,
         phone = EXCLUDED.phone,
         billing_address = EXCLUDED.billing_address,
         gstin = EXCLUDED.gstin,
         updated_at = CURRENT_TIMESTAMP
       RETURNING id`,
      [
        client.companyName,
        client.contactPerson || null,
        email,
        client.phone || null,
        client.billingAddress || null,
        client.gstin || null,
      ],
    );
    return rows[0].id;
  }

  async insertQuotation(manager, quotation, userId) {
    const year = Number(quotation.quotationDate.slice(0, 4));
    const counterRows = await manager.query(
      `INSERT INTO quotation_number_counters (year, last_number)
       VALUES ($1, 1)
       ON CONFLICT (year) DO UPDATE
       SET last_number = quotation_number_counters.last_number + 1
       RETURNING last_number`,
      [year],
    );
    const quotationNumber = `ST-Q-${year}-${String(counterRows[0].last_number).padStart(4, "0")}`;
    const clientId = await this.saveClient(manager, quotation.client);

    const rows = await manager.query(
      `INSERT INTO quotations (
        quotation_number, status, quotation_date, valid_until, project_title,
        project_description, project_category, currency, delivery_timeline,
        company_details, client_id, client_snapshot, project_scope, discount_type,
        discount_value, discount_label, tax_rate, subtotal, discount_amount,
        tax_amount, total_amount, created_by, updated_by
      ) VALUES (
        $1, 'DRAFT', $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb,
        $12::jsonb, $13, $14, $15, $16, $17, $18, $19, $20, $21, $21
      ) RETURNING id`,
      [
        quotationNumber,
        quotation.quotationDate,
        quotation.validUntil,
        quotation.projectTitle,
        quotation.projectDescription || null,
        quotation.projectCategory || null,
        quotation.currency,
        quotation.deliveryTimeline || null,
        JSON.stringify(quotation.companyDetails),
        clientId,
        JSON.stringify(quotation.client),
        JSON.stringify(quotation.projectScope),
        quotation.discountType,
        quotation.discountValue,
        quotation.discountLabel,
        quotation.taxRate,
        quotation.subtotal,
        quotation.discountAmount,
        quotation.taxAmount,
        quotation.totalAmount,
        userId || null,
      ],
    );
    const quotationId = rows[0].id;
    await this.insertItemsAndMilestones(manager, quotationId, quotation);
    await manager.query(
      `INSERT INTO quotation_status_history (quotation_id, from_status, to_status, changed_by, note)
       VALUES ($1, NULL, 'DRAFT', $2, 'Quotation created')`,
      [quotationId, userId || null],
    );
    return quotationId;
  }

  async expireEligible(manager) {
    const candidates = await manager.query(
      `SELECT id, status
       FROM quotations
       WHERE deleted_at IS NULL
         AND status IN ('DRAFT', 'SENT')
         AND valid_until < CURRENT_DATE
       LIMIT 500
       FOR UPDATE SKIP LOCKED`,
    );
    if (!candidates.length) return;
    const ids = candidates.map((item) => item.id);
    await manager.query(
      `UPDATE quotations SET status = 'EXPIRED', updated_at = CURRENT_TIMESTAMP
       WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    for (const candidate of candidates) {
      await manager.query(
        `INSERT INTO quotation_status_history (quotation_id, from_status, to_status, note)
         VALUES ($1, $2, 'EXPIRED', 'Automatically expired after the validity date')`,
        [candidate.id, candidate.status],
      );
    }
  }

  async getByIdWithManager(manager, id, { includeDeleted = false } = {}) {
    const rows = await manager.query(
      `SELECT q.*
       FROM quotations q
       WHERE q.id = $1 ${includeDeleted ? "" : "AND q.deleted_at IS NULL"}
       LIMIT 1`,
      [id],
    );
    const row = rows[0];
    if (!row)
      throw new AppError("Quotation not found.", 404, "QUOTATION_NOT_FOUND");

    const [items, milestones, statusHistory] = await Promise.all([
      manager.query(
        `SELECT id, service_name AS "serviceName", description, quantity, unit_price AS "unitPrice", amount, position
         FROM quotation_items WHERE quotation_id = $1 ORDER BY position ASC`,
        [id],
      ),
      manager.query(
        `SELECT id, label, payment_type AS "paymentType", percentage, amount, position
         FROM quotation_payment_milestones WHERE quotation_id = $1 ORDER BY position ASC`,
        [id],
      ),
      manager.query(
        `SELECT id, from_status AS "fromStatus", to_status AS "toStatus", changed_by AS "changedBy", note, created_at AS "createdAt"
         FROM quotation_status_history WHERE quotation_id = $1 ORDER BY created_at ASC`,
        [id],
      ),
    ]);

    const result = mapQuotationRow(row, {
      items: items.map((item) => ({
        id: item.id,
        serviceName: item.serviceName,
        description: item.description || "",
        quantity: String(item.quantity),
        unitPrice: String(item.unitPrice),
        amount: String(item.amount),
      })),
      milestones: milestones.map((milestone) => ({
        id: milestone.id,
        label: milestone.label,
        paymentType: milestone.paymentType,
        percentage:
          milestone.percentage === null
            ? null
            : normalizeDatabaseDecimal(milestone.percentage),
        amount: String(milestone.amount),
      })),
      statusHistory,
    });
    result.client.id = row.client_id || result.client.id || null;
    return result;
  }

  async create(input, userId) {
    const profile = input.companyDetails
      ? null
      : await this.getCompanyProfile();
    const quotation = this.normalizePayload(input, profile);
    return this.dataSource.transaction(async (manager) => {
      const id = await this.insertQuotation(manager, quotation, userId);
      return this.getByIdWithManager(manager, id);
    });
  }

  async update(id, input, userId) {
    const profile = input.companyDetails
      ? null
      : await this.getCompanyProfile();
    const quotation = this.normalizePayload(input, profile);
    return this.dataSource.transaction(async (manager) => {
      await this.expireEligible(manager);
      const existingRows = await manager.query(
        `SELECT status FROM quotations WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!existingRows[0])
        throw new AppError("Quotation not found.", 404, "QUOTATION_NOT_FOUND");
      if (existingRows[0].status !== "DRAFT") {
        throw new AppError(
          "Only draft quotations can be edited. Duplicate a sent quotation to prepare a revision.",
          409,
          "QUOTATION_NOT_EDITABLE",
        );
      }

      const clientId = await this.saveClient(manager, quotation.client);
      await manager.query(
        `UPDATE quotations SET
          quotation_date = $2, valid_until = $3, project_title = $4,
          project_description = $5, project_category = $6, currency = $7,
          delivery_timeline = $8, company_details = $9::jsonb, client_id = $10,
          client_snapshot = $11::jsonb, project_scope = $12::jsonb,
          discount_type = $13, discount_value = $14, discount_label = $15,
          tax_rate = $16, subtotal = $17, discount_amount = $18, tax_amount = $19,
          total_amount = $20, updated_by = $21, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [
          id,
          quotation.quotationDate,
          quotation.validUntil,
          quotation.projectTitle,
          quotation.projectDescription || null,
          quotation.projectCategory || null,
          quotation.currency,
          quotation.deliveryTimeline || null,
          JSON.stringify(quotation.companyDetails),
          clientId,
          JSON.stringify(quotation.client),
          JSON.stringify(quotation.projectScope),
          quotation.discountType,
          quotation.discountValue,
          quotation.discountLabel,
          quotation.taxRate,
          quotation.subtotal,
          quotation.discountAmount,
          quotation.taxAmount,
          quotation.totalAmount,
          userId || null,
        ],
      );
      await manager.query(
        "DELETE FROM quotation_items WHERE quotation_id = $1",
        [id],
      );
      await manager.query(
        "DELETE FROM quotation_payment_milestones WHERE quotation_id = $1",
        [id],
      );
      await this.insertItemsAndMilestones(manager, id, quotation);
      return this.getByIdWithManager(manager, id);
    });
  }

  async list({
    page = 1,
    limit = 20,
    search = "",
    status = "",
    sortBy = "createdAt",
    sortOrder = "DESC",
  } = {}) {
    const normalizedPage = Math.max(1, Number.parseInt(page, 10) || 1);
    const normalizedLimit = Math.min(
      100,
      Math.max(1, Number.parseInt(limit, 10) || 20),
    );
    const sortColumn = SORT_COLUMNS[sortBy] || SORT_COLUMNS.createdAt;
    const order = String(sortOrder).toUpperCase() === "ASC" ? "ASC" : "DESC";
    const cleanSearch = String(search || "")
      .trim()
      .slice(0, 255);
    const cleanStatus = String(status || "").toUpperCase();
    if (cleanStatus && !ALLOWED_STATUSES.has(cleanStatus)) {
      throw new AppError(
        "Invalid quotation status filter.",
        400,
        "INVALID_QUOTATION_STATUS",
      );
    }

    return this.dataSource.transaction(async (manager) => {
      await this.expireEligible(manager);
      const where = ["q.deleted_at IS NULL"];
      const params = [];
      if (cleanSearch) {
        params.push(`%${cleanSearch}%`);
        where.push(
          `(q.quotation_number ILIKE $${params.length} OR q.project_title ILIKE $${params.length} OR COALESCE(q.client_snapshot->>'companyName', '') ILIKE $${params.length} OR COALESCE(q.client_snapshot->>'email', '') ILIKE $${params.length})`,
        );
      }
      if (cleanStatus) {
        params.push(cleanStatus);
        where.push(`q.status = $${params.length}`);
      }
      const filter = where.join(" AND ");
      const countRows = await manager.query(
        `SELECT COUNT(*)::int AS total FROM quotations q WHERE ${filter}`,
        params,
      );
      const offset = (normalizedPage - 1) * normalizedLimit;
      params.push(normalizedLimit, offset);
      const rows = await manager.query(
        `SELECT q.* FROM quotations q WHERE ${filter}
         ORDER BY ${sortColumn} ${order}, q.id ASC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        items: rows.map((row) => mapQuotationRow(row)),
        pagination: {
          total: Number(countRows[0]?.total || 0),
          page: normalizedPage,
          limit: normalizedLimit,
          totalPages: Math.ceil(
            Number(countRows[0]?.total || 0) / normalizedLimit,
          ),
        },
      };
    });
  }

  async get(id, { reconcileAdvanceInvoice = true } = {}) {
    const quotation = await this.dataSource.transaction(async (manager) => {
      await this.expireEligible(manager);
      return this.getByIdWithManager(manager, id);
    });
    if (this.quotationInvoiceService) {
      quotation.advanceInvoice =
        await this.quotationInvoiceService.getSummaryForQuotation(id);
      quotation.payments = await this.quotationInvoiceService.listPayments(id);
      if (reconcileAdvanceInvoice) {
        try {
          const settledInvoice =
            await this.quotationInvoiceService.markAdvanceInvoicePaidIfSettled(
              quotation,
            );
          if (settledInvoice) quotation.advanceInvoice = settledInvoice;
        } catch (error) {
          console.error(
            `[ADVANCE INVOICE SETTLEMENT ERROR] ${quotation.quotationNumber}:`,
            error.message,
          );
        }
      }
    }
    return quotation;
  }

  async recordPayment(id, input, userId) {
    if (!this.quotationInvoiceService) {
      throw new AppError(
        "Quotation payment receipts are not configured.",
        503,
        "QUOTATION_PAYMENT_UNAVAILABLE",
      );
    }
    const quotation = await this.get(id);
    return this.quotationInvoiceService.recordPayment(quotation, input, userId);
  }

  async retryPaymentReceipt(id, paymentId, recipientPhone = "") {
    if (!this.quotationInvoiceService) {
      throw new AppError(
        "Quotation payment receipts are not configured.",
        503,
        "QUOTATION_PAYMENT_UNAVAILABLE",
      );
    }
    const quotation = await this.get(id);
    return this.quotationInvoiceService.retryPaymentReceipt(
      quotation,
      paymentId,
      recipientPhone,
    );
  }

  async getStats() {
    return this.dataSource.transaction(async (manager) => {
      await this.expireEligible(manager);
      const [counts, values] = await Promise.all([
        manager.query(
          `SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE status = 'DRAFT')::int AS draft,
             COUNT(*) FILTER (WHERE status = 'SENT')::int AS sent,
             COUNT(*) FILTER (WHERE status = 'ACCEPTED')::int AS accepted,
             COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected,
             COUNT(*) FILTER (WHERE status = 'EXPIRED')::int AS expired
           FROM quotations WHERE deleted_at IS NULL`,
        ),
        manager.query(
          `SELECT currency, COALESCE(SUM(total_amount), 0)::numeric(16,2) AS total
           FROM quotations WHERE deleted_at IS NULL GROUP BY currency ORDER BY currency`,
        ),
      ]);
      return {
        total: Number(counts[0]?.total || 0),
        draft: Number(counts[0]?.draft || 0),
        sent: Number(counts[0]?.sent || 0),
        accepted: Number(counts[0]?.accepted || 0),
        rejected: Number(counts[0]?.rejected || 0),
        expired: Number(counts[0]?.expired || 0),
        totalQuotedValueByCurrency: values.map((row) => ({
          currency: row.currency,
          total: String(row.total),
        })),
      };
    });
  }

  async listClients({ search = "", limit = 30 } = {}) {
    const take = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 30));
    const query = String(search || "")
      .trim()
      .slice(0, 255);
    const params = [];
    let filter = "";
    if (query) {
      params.push(`%${query}%`);
      filter = `WHERE company_name ILIKE $1 OR COALESCE(contact_person, '') ILIKE $1 OR COALESCE(email, '') ILIKE $1`;
    }
    params.push(take);
    return this.dataSource.query(
      `SELECT id, company_name AS "companyName", contact_person AS "contactPerson", email, phone,
        billing_address AS "billingAddress", gstin
       FROM quotation_clients ${filter} ORDER BY updated_at DESC LIMIT $${params.length}`,
      params,
    );
  }

  async changeStatus(id, { status, note = "" }, userId) {
    const nextStatus = String(status || "").toUpperCase();
    if (!["SENT", "ACCEPTED", "REJECTED"].includes(nextStatus)) {
      throw new AppError(
        "Status can be changed to Sent, Accepted, or Rejected.",
        400,
        "INVALID_QUOTATION_STATUS",
      );
    }
    const quotation = await this.dataSource.transaction(async (manager) => {
      await this.expireEligible(manager);
      const rows = await manager.query(
        `SELECT status FROM quotations WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      const current = rows[0]?.status;
      if (!current)
        throw new AppError("Quotation not found.", 404, "QUOTATION_NOT_FOUND");
      const allowed =
        (current === "DRAFT" && nextStatus === "SENT") ||
        (current === "SENT" && ["ACCEPTED", "REJECTED"].includes(nextStatus));
      if (!allowed) {
        throw new AppError(
          `Quotation cannot move from ${current} to ${nextStatus}.`,
          409,
          "INVALID_QUOTATION_STATUS_TRANSITION",
        );
      }
      const timestampColumn =
        nextStatus === "SENT"
          ? "sent_at"
          : nextStatus === "ACCEPTED"
            ? "accepted_at"
            : "rejected_at";
      await manager.query(
        `UPDATE quotations SET status = $2, ${timestampColumn} = CURRENT_TIMESTAMP,
          updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [id, nextStatus, userId || null],
      );
      await manager.query(
        `INSERT INTO quotation_status_history (quotation_id, from_status, to_status, changed_by, note)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, current, nextStatus, userId || null, cleanText(note, 500) || null],
      );
      return this.getByIdWithManager(manager, id);
    });

    if (nextStatus === "ACCEPTED" && this.quotationInvoiceService) {
      try {
        quotation.advanceInvoice =
          await this.quotationInvoiceService.issueForAcceptedQuotation(
            quotation,
          );
      } catch (error) {
        console.error(
          `[QUOTATION INVOICE ISSUE ERROR] ${quotation.quotationNumber}:`,
          error.message,
        );
        quotation.advanceInvoice = {
          status: "ISSUED",
          whatsappDeliveryStatus: "FAILED",
          whatsappDeliveryError: error.message,
        };
      }
    }

    return quotation;
  }

  async duplicate(id, userId) {
    const source = await this.get(id);
    const input = {
      ...source,
      client: { ...source.client, id: source.clientId },
      companyDetails: source.companyDetails,
      items: source.items.map(
        ({ serviceName, description, quantity, unitPrice }) => ({
          serviceName,
          description,
          quantity,
          unitPrice,
        }),
      ),
      milestones: source.milestones.map(
        ({ label, paymentType, percentage, amount }) => ({
          label,
          paymentType,
          percentage,
          amount,
        }),
      ),
    };
    delete input.id;
    delete input.statusHistory;
    delete input.status;
    delete input.quotationNumber;
    delete input.createdAt;
    delete input.updatedAt;
    delete input.sentAt;
    delete input.acceptedAt;
    delete input.rejectedAt;
    return this.create(input, userId);
  }

  async retryInvoice(id, recipientPhone = "") {
    if (!this.quotationInvoiceService) {
      throw new AppError(
        "Quotation invoice delivery is not configured.",
        503,
        "QUOTATION_INVOICE_UNAVAILABLE",
      );
    }
    const quotation = await this.get(id, { reconcileAdvanceInvoice: false });
    if (quotation.status !== "ACCEPTED") {
      throw new AppError(
        "Only accepted quotations can resend an advance invoice.",
        409,
        "QUOTATION_NOT_ACCEPTED",
      );
    }
    return this.quotationInvoiceService.retryForAcceptedQuotation(
      quotation,
      recipientPhone,
    );
  }

  async remove(id, userId) {
    const rows = await this.dataSource.query(
      `UPDATE quotations SET deleted_at = CURRENT_TIMESTAMP, deleted_by = $2,
        updated_by = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
      [id, userId || null],
    );
    if (!rows[0])
      throw new AppError("Quotation not found.", 404, "QUOTATION_NOT_FOUND");
    return { id, deleted: true };
  }

  async getPdf(id) {
    const quotation = await this.get(id);
    const pdf = await this.pdfGenerator.generateQuotationPdfBuffer(quotation);
    return { pdf, filename: `${quotation.quotationNumber}.pdf` };
  }
}
