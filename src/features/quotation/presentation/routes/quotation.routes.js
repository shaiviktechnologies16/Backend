import { Router } from "express";
import { validateQuotationInvoiceRetry, validateQuotationPayload, validateQuotationPayment, validateQuotationStatus } from "../validators/quotation.validator.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validateId = (req, res, next) => {
  if (!UUID_PATTERN.test(req.params.id)) {
    return res.status(400).json({ success: false, error: { code: "INVALID_QUOTATION_ID", message: "Quotation ID is invalid." } });
  }
  return next();
};
const validatePaymentId = (req, res, next) => {
  if (!UUID_PATTERN.test(req.params.paymentId)) {
    return res.status(400).json({ success: false, error: { code: "INVALID_PAYMENT_ID", message: "Payment ID is invalid." } });
  }
  return next();
};

export function createQuotationRoutes({ quotationController, middleware = [] }) {
  const router = Router();

  router.get("/stats", ...middleware, quotationController.stats);
  router.get("/company-profile", ...middleware, quotationController.getCompanyProfile);
  router.get("/clients", ...middleware, quotationController.listClients);
  router.get("/", ...middleware, quotationController.list);
  router.post("/", ...middleware, validateQuotationPayload, quotationController.create);

  router.post("/:id/duplicate", ...middleware, validateId, quotationController.duplicate);
  router.post("/:id/invoice/retry", ...middleware, validateId, validateQuotationInvoiceRetry, quotationController.retryInvoice);
  router.post("/:id/payments", ...middleware, validateId, validateQuotationPayment, quotationController.recordPayment);
  router.post("/:id/payments/:paymentId/retry", ...middleware, validateId, validatePaymentId, validateQuotationInvoiceRetry, quotationController.retryPaymentReceipt);
  router.patch("/:id/status", ...middleware, validateId, validateQuotationStatus, quotationController.changeStatus);
  router.get("/:id/pdf", ...middleware, validateId, quotationController.pdf);
  router.get("/:id", ...middleware, validateId, quotationController.get);
  router.patch("/:id", ...middleware, validateId, validateQuotationPayload, quotationController.update);
  router.delete("/:id", ...middleware, validateId, quotationController.remove);

  return router;
}
