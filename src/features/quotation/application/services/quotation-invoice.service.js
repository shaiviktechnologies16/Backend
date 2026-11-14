import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "../../../../common/errors/AppError.js";
import { normalizeWhatsAppPhone } from "../../../../common/utils/normalize-whatsapp-phone.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dateParts(date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function formatPercentage(value) {
  const text = String(value ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return "";
  const [whole, fraction = ""] = text.split(".");
  const normalized = fraction.replace(/0+$/, "");
  return normalized ? `${whole}.${normalized}` : whole;
}

function toMinorUnits(value) {
  const text = String(value ?? "0").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) {
    throw new AppError("Payment amount must be a positive value with at most two decimal places.", 400, "INVALID_PAYMENT_AMOUNT");
  }
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function fromMinorUnits(value) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

function normalizePaymentDate(value) {
  let dateText;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new AppError("Payment date must be a valid calendar date.", 400, "INVALID_PAYMENT_DATE");
    }
    dateText = value.toISOString().slice(0, 10);
  } else {
    const text = String(value ?? "").trim();
    const dateOnly = text.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/);
    if (dateOnly) {
      dateText = dateOnly[1];
    } else {
      const parsed = new Date(text);
      if (Number.isNaN(parsed.getTime())) {
        throw new AppError("Payment date must be a valid calendar date.", 400, "INVALID_PAYMENT_DATE");
      }
      dateText = parsed.toISOString().slice(0, 10);
    }
  }

  const date = new Date(`${dateText}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateText) {
    throw new AppError("Payment date must be a valid calendar date.", 400, "INVALID_PAYMENT_DATE");
  }
  return dateText;
}

function formatPaymentDate(value) {
  const date = new Date(`${normalizePaymentDate(value)}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export class QuotationInvoiceService {
  constructor({ dataSource, pdfInvoiceGenerator, invoiceService }) {
    this.dataSource = dataSource;
    this.pdfInvoiceGenerator = pdfInvoiceGenerator;
    this.invoiceService = invoiceService;
    this.invoicesDir = path.join(__dirname, "../../../../../storage/quotation-invoices");
    fs.mkdirSync(this.invoicesDir, { recursive: true });
  }

  toSummary(row) {
    if (!row) return null;
    return {
      id: row.id,
      invoiceNumber: row.invoice_number,
      invoiceDate: row.invoice_date,
      milestoneLabel: row.milestone_label,
      amountDue: String(row.amount_due),
      currency: row.currency,
      recipientPhone: row.recipient_phone || null,
      status: row.status,
      whatsappDeliveryStatus: row.whatsapp_delivery_status,
      whatsappDeliveryError: row.whatsapp_delivery_error || null,
    };
  }

  toPaymentSummary(row) {
    return {
      id: row.id,
      receiptNumber: row.receipt_number,
      milestoneLabel: row.milestone_label,
      paymentDate: normalizePaymentDate(row.payment_date),
      paymentMethod: row.payment_method,
      referenceNumber: row.reference_number || "",
      amount: String(row.amount),
      cumulativePaid: String(row.cumulative_paid),
      balanceDue: String(row.balance_due),
      currency: row.currency,
      recipientPhone: row.recipient_phone || null,
      whatsappDeliveryStatus: row.whatsapp_delivery_status,
      whatsappDeliveryError: row.whatsapp_delivery_error || null,
    };
  }

  async findForQuotation(quotationId) {
    const rows = await this.dataSource.query(
      "SELECT * FROM quotation_invoices WHERE quotation_id = $1 LIMIT 1",
      [quotationId],
    );
    return rows[0] || null;
  }

  async getSummaryForQuotation(quotationId) {
    const rows = await this.dataSource.query(
      `SELECT qi.*,
        COALESCE(NULLIF(qi.recipient_phone, ''), NULLIF(q.client_snapshot->>'phone', ''), qc.phone) AS resolved_recipient_phone
       FROM quotation_invoices qi
       INNER JOIN quotations q ON q.id = qi.quotation_id
       LEFT JOIN quotation_clients qc ON qc.id = q.client_id
       WHERE qi.quotation_id = $1 LIMIT 1`,
      [quotationId],
    );
    const row = rows[0];
    if (!row) return null;
    row.recipient_phone = row.resolved_recipient_phone || row.recipient_phone;
    return this.toSummary(row);
  }

  async listPayments(quotationId) {
    const rows = await this.dataSource.query(
      `SELECT * FROM quotation_payments WHERE quotation_id = $1
       ORDER BY payment_date DESC, created_at DESC`,
      [quotationId],
    );
    return rows.map((row) => this.toPaymentSummary(row));
  }

  async resolveQuotationClient(quotation) {
    const client = { ...(quotation.client || {}) };
    if (!String(client.phone || "").trim() && quotation.clientId) {
      const rows = await this.dataSource.query(
        "SELECT phone FROM quotation_clients WHERE id = $1 LIMIT 1",
        [quotation.clientId],
      );
      client.phone = rows[0]?.phone || "";
    }
    return client;
  }

  async deliverInvoice(quotation, invoice, pdfBuffer, recipientPhone = "", { paid = false } = {}) {
    if (!this.invoiceService?.deliverInvoiceToWhatsapp) {
      const error = "WhatsApp invoice delivery is not configured.";
      await this.dataSource.query(
        `UPDATE quotation_invoices SET whatsapp_delivery_status = 'FAILED',
          whatsapp_delivery_error = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [error, invoice.id],
      );
      return { sent: false, error };
    }

    const client = await this.resolveQuotationClient(quotation);
    const rawPhone = String(recipientPhone || invoice.recipient_phone || client.phone || "").trim();
    const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
    if (!normalizedPhone.isValid) {
      const error = rawPhone
        ? "Recipient phone number is invalid. Enter a 10-digit Indian number or include the full country code."
        : "Recipient phone number is missing. Add a valid customer phone number before sending the invoice via WhatsApp.";
      await this.dataSource.query(
        `UPDATE quotation_invoices SET recipient_phone = $1,
          whatsapp_delivery_status = 'FAILED', whatsapp_delivery_error = $2,
          updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
        [rawPhone || null, error, invoice.id],
      );
      return { sent: false, error };
    }
    const phone = normalizedPhone.e164;
    client.phone = phone;
    await this.dataSource.query(
      `UPDATE quotation_invoices SET recipient_phone = $1,
        whatsapp_delivery_status = 'PENDING', whatsapp_delivery_error = NULL,
        updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [phone, invoice.id],
    );
    const currencyAmount = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: quotation.currency || "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(invoice.amount_due));
    const percentage = invoice.milestone_percentage
      ? formatPercentage(invoice.milestone_percentage)
      : "";
    const milestoneText = percentage ? ` (${percentage}%)` : "";
    const caption = paid
      ? `Hello ${client.companyName || ""},

The ${invoice.milestone_label}${milestoneText} payment milestone for quotation ${quotation.quotationNumber} has been settled. The advance invoice is attached with its PAID status.

Invoice: ${invoice.invoice_number}
Amount settled: ${currencyAmount}

Thank you,
${quotation.companyDetails?.companyName || "Shaivik Technologies"}`
      : `Hello ${client.companyName || ""},

Your quotation ${quotation.quotationNumber} for ${quotation.projectTitle} has been accepted. The advance invoice for the ${invoice.milestone_label}${milestoneText} payment milestone is attached.

Invoice: ${invoice.invoice_number}
Amount due: ${currencyAmount}

Thank you,
${quotation.companyDetails?.companyName || "Shaivik Technologies"}`;

    return this.invoiceService.deliverInvoiceToWhatsapp({
      invoiceRecord: invoice,
      organizationId: null,
      customer: client,
      pdfBuffer,
      pdfFileName: `${invoice.invoice_number}.pdf`,
      invoiceNumber: invoice.invoice_number,
      planName: quotation.projectTitle,
      totalPaidStr: currencyAmount,
      subscriptionPeriodStr: `Accepted quotation ${quotation.quotationNumber}`,
      deliveryTable: "quotation_invoices",
      customCaption: caption,
    });
  }

  async issueForAcceptedQuotation(quotation, recipientPhone = "") {
    const existing = await this.findForQuotation(quotation.id);
    if (existing) return this.toSummary(existing);

    const milestone = quotation.milestones?.[0];
    if (!milestone) throw new Error("The accepted quotation has no first payment milestone.");

    const amountDue = String(milestone.amount || "0");
    if (!/^\d+(?:\.\d{1,2})?$/.test(amountDue) || Number(amountDue) <= 0) {
      throw new Error("The first payment milestone does not have a valid invoice amount.");
    }

    const now = new Date();
    const { year, month, day } = dateParts(now);
    const invoiceDate = `${year}-${month}-${day}`;
    const invoiceDateStr = new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(now);
    const sequenceRows = await this.dataSource.query(
      "SELECT nextval('invoice_number_seq') AS seq",
    );
    if (!sequenceRows[0]?.seq) throw new Error("Could not allocate an invoice number.");
    const sequence = String(sequenceRows[0].seq).padStart(3, "0");
    const invoiceNumber = `INV-${year}${month}${day}-${sequence}`;
    const percentage = milestone.paymentType === "PERCENTAGE"
      ? String(milestone.percentage || "")
      : null;
    const resolvedClient = await this.resolveQuotationClient(quotation);
    const rawInvoiceRecipientPhone = String(recipientPhone || resolvedClient.phone || "").trim();
    const normalizedInvoiceRecipientPhone = normalizeWhatsAppPhone(rawInvoiceRecipientPhone);
    const invoiceRecipientPhone = normalizedInvoiceRecipientPhone.isValid
      ? normalizedInvoiceRecipientPhone.e164
      : rawInvoiceRecipientPhone;

    const insertedRows = await this.dataSource.query(
      `INSERT INTO quotation_invoices (
        quotation_id, invoice_number, invoice_date, milestone_label,
        milestone_percentage, amount_due, currency, recipient_phone, status, whatsapp_delivery_status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ISSUED', 'PENDING')
      ON CONFLICT (quotation_id) DO NOTHING
      RETURNING *`,
      [
        quotation.id,
        invoiceNumber,
        invoiceDate,
        milestone.label,
        percentage,
        amountDue,
        quotation.currency || "INR",
        invoiceRecipientPhone || null,
      ],
    );
    const invoice = insertedRows[0];
    if (!invoice) return this.toSummary(await this.findForQuotation(quotation.id));

    const milestoneShare = percentage ? formatPercentage(percentage) : "";
    const pdfFileName = `${invoiceNumber}.pdf`;
    const pdfPath = path.join(this.invoicesDir, pdfFileName);
    let pdfBuffer;

    try {
      pdfBuffer = await this.pdfInvoiceGenerator.generateQuotationAdvanceInvoicePdfBuffer({
        invoiceNumber,
        invoiceDateStr,
        quotationNumber: quotation.quotationNumber,
        projectTitle: quotation.projectTitle,
        milestoneLabel: milestone.label,
        milestonePercentage: milestoneShare,
        amountDue,
        quotationTotal: quotation.totalAmount,
        invoiceStatus: invoice.status || "ISSUED",
        currency: quotation.currency || "INR",
        companyDetails: quotation.companyDetails,
        client: quotation.client,
      });
      fs.writeFileSync(pdfPath, pdfBuffer);
      const updatedRows = await this.dataSource.query(
        `UPDATE quotation_invoices SET pdf_path = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2 RETURNING *`,
        [`storage/quotation-invoices/${pdfFileName}`, invoice.id],
      );
      Object.assign(invoice, updatedRows[0] || {}, {
        pdf_path: `storage/quotation-invoices/${pdfFileName}`,
      });
    } catch (error) {
      await this.dataSource.query(
        `UPDATE quotation_invoices SET whatsapp_delivery_status = 'FAILED',
          whatsapp_delivery_error = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [`Invoice PDF could not be generated or saved: ${error.message}`, invoice.id],
      );
      return this.toSummary({
        ...invoice,
        whatsapp_delivery_status: "FAILED",
        whatsapp_delivery_error: `Invoice PDF could not be generated or saved: ${error.message}`,
      });
    }

    this.deliverInvoice(quotation, invoice, pdfBuffer, invoiceRecipientPhone).catch((error) => {
      console.error(`[QUOTATION INVOICE DELIVERY ERROR] ${invoiceNumber}:`, error.message);
    });

    return this.toSummary(invoice);
  }

  async markAdvanceInvoicePaidIfSettled(quotation, recipientPhone = "", { deliver = true } = {}) {
    if (quotation.status !== "ACCEPTED") return null;

    const settlement = await this.dataSource.transaction(async (manager) => {
      const invoiceRows = await manager.query(
        `SELECT * FROM quotation_invoices
         WHERE quotation_id = $1 FOR UPDATE`,
        [quotation.id],
      );
      const currentInvoice = invoiceRows[0];
      if (!currentInvoice || !["ISSUED", "PAID"].includes(currentInvoice.status)) return null;

      const paymentRows = await manager.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS total_paid
         FROM quotation_payments
         WHERE quotation_id = $1 AND milestone_label = $2`,
        [quotation.id, currentInvoice.milestone_label],
      );
      const amountPaid = toMinorUnits(paymentRows[0]?.total_paid || "0");
      const amountDue = toMinorUnits(currentInvoice.amount_due);
      if (amountPaid < amountDue) return null;
      if (currentInvoice.status === "PAID") {
        return { invoice: currentInvoice, transitioned: false };
      }

      const updatedRows = await manager.query(
        `UPDATE quotation_invoices SET status = 'PAID', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'ISSUED' RETURNING *`,
        [currentInvoice.id],
      );
      return updatedRows[0] ? { invoice: updatedRows[0], transitioned: true } : null;
    });
    if (!settlement) return null;
    const { invoice, transitioned } = settlement;

    const pdfFileName = `${invoice.invoice_number}.pdf`;
    const pdfPath = path.join(this.invoicesDir, pdfFileName);
    const pdfVersionMarker = Buffer.from("shaivik-advance-invoice-layout-v2");
    const existingPdf = fs.existsSync(pdfPath) ? fs.readFileSync(pdfPath) : null;
    const pdfIsCurrent = Boolean(existingPdf?.includes(pdfVersionMarker));
    if (!transitioned && pdfIsCurrent) return this.toSummary(invoice);

    try {
      const pdfBuffer = await this.pdfInvoiceGenerator.generateQuotationAdvanceInvoicePdfBuffer({
        invoiceNumber: invoice.invoice_number,
        invoiceDateStr: formatPaymentDate(invoice.invoice_date),
        quotationNumber: quotation.quotationNumber,
        projectTitle: quotation.projectTitle,
        milestoneLabel: invoice.milestone_label,
        milestonePercentage: invoice.milestone_percentage
          ? formatPercentage(invoice.milestone_percentage)
          : "",
        amountDue: invoice.amount_due,
        quotationTotal: quotation.totalAmount,
        invoiceStatus: "PAID",
        currency: invoice.currency || quotation.currency || "INR",
        companyDetails: quotation.companyDetails,
        client: quotation.client,
      });
      fs.writeFileSync(pdfPath, pdfBuffer);
      const updatedRows = await this.dataSource.query(
        `UPDATE quotation_invoices SET pdf_path = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2 RETURNING *`,
        [`storage/quotation-invoices/${pdfFileName}`, invoice.id],
      );
      Object.assign(invoice, updatedRows[0] || {}, {
        pdf_path: `storage/quotation-invoices/${pdfFileName}`,
      });
      if (deliver && (transitioned || !pdfIsCurrent)) {
        const paymentPhone = quotation.payments?.find(
          (payment) => payment.milestoneLabel === invoice.milestone_label && payment.recipientPhone,
        )?.recipientPhone;
        this.deliverInvoice(quotation, invoice, pdfBuffer, recipientPhone || paymentPhone, { paid: true }).catch((error) => {
          console.error(`[PAID ADVANCE INVOICE DELIVERY ERROR] ${invoice.invoice_number}:`, error.message);
        });
      }
      return this.toSummary(invoice);
    } catch (error) {
      if (transitioned) {
        await this.dataSource.query(
          `UPDATE quotation_invoices SET status = 'ISSUED',
            whatsapp_delivery_error = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND status = 'PAID'`,
          [`Paid invoice PDF could not be generated or saved: ${error.message}`, invoice.id],
        );
      }
      throw error;
    }
  }

  async retryForAcceptedQuotation(quotation, recipientPhone = "") {
    if (quotation.status !== "ACCEPTED") {
      throw new AppError("Only accepted quotations can resend an advance invoice.", 409, "QUOTATION_NOT_ACCEPTED");
    }
    await this.markAdvanceInvoicePaidIfSettled(quotation, recipientPhone, { deliver: false });
    const invoice = await this.findForQuotation(quotation.id);
    if (!invoice) return this.issueForAcceptedQuotation(quotation, recipientPhone);

    const pdfPath = path.join(this.invoicesDir, `${invoice.invoice_number}.pdf`);
    if (!fs.existsSync(pdfPath)) {
      throw new AppError("The stored advance invoice PDF is missing; the invoice must be regenerated.", 500, "QUOTATION_INVOICE_PDF_MISSING");
    }
    const result = await this.deliverInvoice(
      quotation,
      invoice,
      fs.readFileSync(pdfPath),
      recipientPhone,
      { paid: invoice.status === "PAID" },
    );
    const updated = await this.findForQuotation(quotation.id);
    return { ...this.toSummary(updated), deliveryResult: result };
  }

  async deliverPaymentReceipt(quotation, payment, pdfBuffer) {
    if (!this.invoiceService?.deliverInvoiceToWhatsapp) {
      const error = "WhatsApp payment receipt delivery is not configured.";
      await this.dataSource.query(
        `UPDATE quotation_payments SET whatsapp_delivery_status = 'FAILED',
          whatsapp_delivery_error = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [error, payment.id],
      );
      return { sent: false, error };
    }

    const client = await this.resolveQuotationClient(quotation);
    const rawPhone = String(payment.recipient_phone || client.phone || "").trim();
    const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
    if (!normalizedPhone.isValid) {
      const error = rawPhone
        ? "Recipient phone number is invalid. Enter a 10-digit Indian number or include the full country code."
        : "Recipient phone number is missing. Add a valid customer phone number before sending the payment receipt via WhatsApp.";
      await this.dataSource.query(
        `UPDATE quotation_payments SET recipient_phone = $1,
          whatsapp_delivery_status = 'FAILED', whatsapp_delivery_error = $2,
          updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
        [rawPhone || null, error, payment.id],
      );
      return { sent: false, error };
    }
    const phone = normalizedPhone.e164;
    client.phone = phone;
    await this.dataSource.query(
      `UPDATE quotation_payments SET recipient_phone = $1,
        whatsapp_delivery_status = 'PENDING', whatsapp_delivery_error = NULL,
        updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [phone, payment.id],
    );

    const currencyAmount = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: quotation.currency || "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(payment.amount));
    const totalReceived = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: quotation.currency || "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(payment.cumulative_paid));
    const balanceDue = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: quotation.currency || "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(payment.balance_due));
    const caption = `Hello ${client.companyName || ""},

We have received your payment for ${quotation.projectTitle}.

Receipt: ${payment.receipt_number}
Quotation: ${quotation.quotationNumber}
Milestone: ${payment.milestone_label}
Amount received: ${currencyAmount}
Payment method: ${payment.payment_method.replaceAll("_", " ")}
${payment.reference_number ? `Reference: ${payment.reference_number}\n` : ""}Total received: ${totalReceived}
Balance remaining: ${balanceDue}

Thank you,
${quotation.companyDetails?.companyName || "Shaivik Technologies"}`;

    return this.invoiceService.deliverInvoiceToWhatsapp({
      invoiceRecord: payment,
      organizationId: null,
      customer: client,
      pdfBuffer,
      pdfFileName: `${payment.receipt_number}.pdf`,
      invoiceNumber: payment.receipt_number,
      planName: quotation.projectTitle,
      totalPaidStr: currencyAmount,
      subscriptionPeriodStr: `Payment for ${payment.milestone_label}`,
      deliveryTable: "quotation_payments",
      customCaption: caption,
    });
  }

  async generatePaymentReceiptPdf(quotation, payment) {
    const pdfFileName = `${payment.receipt_number}.pdf`;
    const pdfPath = path.join(this.invoicesDir, pdfFileName);
    const pdfBuffer = await this.pdfInvoiceGenerator.generateQuotationPaymentReceiptPdfBuffer({
      receiptNumber: payment.receipt_number,
      paymentDateStr: formatPaymentDate(payment.payment_date),
      paymentMethod: payment.payment_method.replaceAll("_", " "),
      referenceNumber: payment.reference_number || "",
      milestoneLabel: payment.milestone_label,
      amountPaid: payment.amount,
      cumulativePaid: payment.cumulative_paid,
      balanceDue: payment.balance_due,
      quotationTotal: quotation.totalAmount,
      quotationNumber: quotation.quotationNumber,
      projectTitle: quotation.projectTitle,
      currency: payment.currency,
      companyDetails: quotation.companyDetails,
      client: { ...quotation.client, phone: payment.recipient_phone || quotation.client?.phone },
    });
    fs.writeFileSync(pdfPath, pdfBuffer);
    const updatedRows = await this.dataSource.query(
      `UPDATE quotation_payments SET pdf_path = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 RETURNING *`,
      [`storage/quotation-invoices/${pdfFileName}`, payment.id],
    );
    Object.assign(payment, updatedRows[0] || {}, {
      pdf_path: `storage/quotation-invoices/${pdfFileName}`,
    });
    return pdfBuffer;
  }

  async recordPayment(quotation, input, userId) {
    if (quotation.status !== "ACCEPTED") {
      throw new AppError("Payments can only be recorded for accepted quotations.", 409, "QUOTATION_NOT_ACCEPTED");
    }
    const amount = String(input.amount || "").trim();
    const amountMinor = toMinorUnits(amount);
    if (amountMinor <= 0n) {
      throw new AppError("Payment amount must be greater than zero.", 400, "INVALID_PAYMENT_AMOUNT");
    }
    const normalizedPaymentDate = normalizePaymentDate(input.paymentDate);
    const rawPaymentPhone = String(input.recipientPhone || quotation.client?.phone || "").trim();
    const normalizedPaymentPhone = normalizeWhatsAppPhone(rawPaymentPhone);
    const paymentPhone = normalizedPaymentPhone.isValid
      ? normalizedPaymentPhone.e164
      : rawPaymentPhone;

    const payment = await this.dataSource.transaction(async (manager) => {
      const quoteRows = await manager.query(
        `SELECT status, total_amount, currency FROM quotations
         WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [quotation.id],
      );
      const currentQuote = quoteRows[0];
      if (!currentQuote) throw new AppError("Quotation not found.", 404, "QUOTATION_NOT_FOUND");
      if (currentQuote.status !== "ACCEPTED") {
        throw new AppError("Payments can only be recorded for accepted quotations.", 409, "QUOTATION_NOT_ACCEPTED");
      }

      const paidRows = await manager.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS total_paid
         FROM quotation_payments WHERE quotation_id = $1`,
        [quotation.id],
      );
      const totalMinor = toMinorUnits(currentQuote.total_amount);
      const alreadyPaidMinor = toMinorUnits(paidRows[0]?.total_paid || "0");
      const balanceMinor = totalMinor - alreadyPaidMinor;
      if (amountMinor > balanceMinor) {
        throw new AppError(
          `Payment exceeds the remaining balance of ${new Intl.NumberFormat("en-IN", { style: "currency", currency: currentQuote.currency || "INR", minimumFractionDigits: 2 }).format(Number(fromMinorUnits(balanceMinor)))}.`,
          400,
          "PAYMENT_EXCEEDS_BALANCE",
        );
      }
      const cumulativeMinor = alreadyPaidMinor + amountMinor;
      const now = new Date();
      const { year, month, day } = dateParts(now);
      const sequenceRows = await manager.query(
        "SELECT nextval('quotation_payment_receipt_seq') AS seq",
      );
      const receiptNumber = `RCP-${year}${month}${day}-${String(sequenceRows[0]?.seq || "").padStart(3, "0")}`;
      const rows = await manager.query(
        `INSERT INTO quotation_payments (
          quotation_id, receipt_number, milestone_label, payment_date, payment_method,
          reference_number, amount, cumulative_paid, balance_due, currency,
          recipient_phone, recorded_by, whatsapp_delivery_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'PENDING')
        RETURNING *`,
        [
          quotation.id,
          receiptNumber,
          String(input.milestoneLabel).trim(),
          normalizedPaymentDate,
          input.paymentMethod,
          String(input.referenceNumber || "").trim() || null,
          fromMinorUnits(amountMinor),
          fromMinorUnits(cumulativeMinor),
          fromMinorUnits(balanceMinor - amountMinor),
          currentQuote.currency || "INR",
          paymentPhone || null,
          userId || null,
        ],
      );
      return rows[0];
    });

    try {
      await this.markAdvanceInvoicePaidIfSettled(quotation, payment.recipient_phone || "");
    } catch (error) {
      console.error(`[ADVANCE INVOICE SETTLEMENT ERROR] ${quotation.quotationNumber}:`, error.message);
    }

    let pdfBuffer;
    try {
      pdfBuffer = await this.generatePaymentReceiptPdf(quotation, payment);
    } catch (error) {
      await this.dataSource.query(
        `UPDATE quotation_payments SET whatsapp_delivery_status = 'FAILED',
          whatsapp_delivery_error = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [`Payment receipt PDF could not be generated or saved: ${error.message}`, payment.id],
      );
      return this.toPaymentSummary({
        ...payment,
        whatsapp_delivery_status: "FAILED",
        whatsapp_delivery_error: `Payment receipt PDF could not be generated or saved: ${error.message}`,
      });
    }

    this.deliverPaymentReceipt(quotation, payment, pdfBuffer).catch((error) => {
      console.error(`[QUOTATION PAYMENT RECEIPT DELIVERY ERROR] ${payment.receipt_number}:`, error.message);
    });
    return this.toPaymentSummary(payment);
  }

  async retryPaymentReceipt(quotation, paymentId, recipientPhone = "") {
    const rows = await this.dataSource.query(
      `SELECT * FROM quotation_payments WHERE id = $1 AND quotation_id = $2 LIMIT 1`,
      [paymentId, quotation.id],
    );
    const payment = rows[0];
    if (!payment) throw new AppError("Payment receipt not found.", 404, "QUOTATION_PAYMENT_NOT_FOUND");
    if (payment.whatsapp_delivery_status === "SENT") {
      throw new AppError("This payment receipt was already sent.", 409, "QUOTATION_PAYMENT_ALREADY_SENT");
    }
    if (payment.whatsapp_delivery_status === "PENDING") {
      throw new AppError("This payment receipt is already being sent.", 409, "QUOTATION_PAYMENT_DELIVERY_PENDING");
    }

    const pdfPath = path.join(this.invoicesDir, `${payment.receipt_number}.pdf`);
    if (String(recipientPhone || "").trim()) {
      const rawPhone = String(recipientPhone).trim();
      const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
      payment.recipient_phone = normalizedPhone.isValid ? normalizedPhone.e164 : rawPhone;
      await this.dataSource.query(
        `UPDATE quotation_payments SET recipient_phone = $1,
          updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [payment.recipient_phone, payment.id],
      );
    }
    const pdfBuffer = fs.existsSync(pdfPath)
      ? fs.readFileSync(pdfPath)
      : await this.generatePaymentReceiptPdf(quotation, payment);
    try {
      await this.markAdvanceInvoicePaidIfSettled(quotation, payment.recipient_phone || recipientPhone);
    } catch (error) {
      console.error(`[ADVANCE INVOICE SETTLEMENT ERROR] ${quotation.quotationNumber}:`, error.message);
    }
    await this.deliverPaymentReceipt(quotation, payment, pdfBuffer);
    const updatedRows = await this.dataSource.query(
      "SELECT * FROM quotation_payments WHERE id = $1 LIMIT 1",
      [payment.id],
    );
    return this.toPaymentSummary(updatedRows[0]);
  }
}
