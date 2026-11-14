import { QuotationService } from "./application/services/quotation.service.js";
import { QuotationInvoiceService } from "./application/services/quotation-invoice.service.js";
import { PdfQuotationGenerator } from "./infrastructure/pdf-quotation.generator.js";
import { QuotationController } from "./presentation/controllers/quotation.controller.js";

export function createQuotationModule({ dataSource, getPlatformConfigUseCase, pdfInvoiceGenerator, invoiceService }) {
  const pdfGenerator = new PdfQuotationGenerator();
  const quotationInvoiceService = new QuotationInvoiceService({ dataSource, pdfInvoiceGenerator, invoiceService });
  const quotationService = new QuotationService({ dataSource, pdfGenerator, getPlatformConfigUseCase, quotationInvoiceService });
  const quotationController = new QuotationController(quotationService);
  return { pdfGenerator, quotationInvoiceService, quotationService, quotationController };
}
