import { generatePaymentReceiptPdf } from "../../infrastructure/services/payment-receipt-pdf.generator.js";

export class ShaivikPaymentsController {
  constructor({ shaivikPaymentsService }) {
    this.service = shaivikPaymentsService;
  }

  // ---- Unified Client Payment API ----
  createPayment = async (req, res, next) => {
    try {
      const idempotencyKey =
        req.headers["idempotency-key"] ||
        req.headers["x-idempotency-key"] ||
        req.body?.idempotencyKey ||
        null;
      const result = await this.service.createPayment({
        application: req.paymentApp,
        input: req.body || {},
        idempotencyKey,
      });
      res.status(result.duplicate ? 200 : 201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getPayment = async (req, res, next) => {
    try {
      const scope = req.paymentApp ? req.paymentApp.id : null;
      if (!scope) await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const result = await this.service.getPublicPayment(req.params.paymentId, scope);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getCheckout = async (req, res, next) => {
    try {
      await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const result = await this.service.getCheckoutDetails(req.params.paymentId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  createUpiIntent = async (req, res, next) => {
    try {
      await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const result = await this.service.createUpiIntent(
        req.params.paymentId,
        req.body?.channel || req.body?.app,
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  createUpiQr = async (req, res, next) => {
    try {
      await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const result = await this.service.createUpiQr(req.params.paymentId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  simulateTestPayment = async (req, res, next) => {
    try {
      await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const result = await this.service.simulateTestPayment(
        req.params.paymentId,
        req.body?.outcome,
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getPaymentStatus = async (req, res, next) => {
    try {
      await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const result = await this.service.getPaymentStatus(req.params.paymentId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  confirmPayment = async (req, res, next) => {
    try {
      await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const result = await this.service.confirmPayment(req.params.paymentId, req.body || {});
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  createRefund = async (req, res, next) => {
    try {
      const scope = req.paymentApp ? req.paymentApp.id : null;
      const requestedBy = req.paymentApp ? `app:${req.paymentApp.apiKey}` : req.user?.email || "platform_admin";
      const idempotencyKey =
        req.headers["idempotency-key"] ||
        req.headers["x-idempotency-key"] ||
        req.body?.idempotencyKey ||
        null;
      const result = await this.service.createRefund({
        paymentId: req.params.paymentId,
        amount: req.body?.amount,
        reason: req.body?.reason,
        idempotencyKey,
        requestedBy,
        applicationIdScope: scope,
        cancelSubscription: req.paymentApp
          ? undefined
          : typeof req.body?.cancelSubscription === "boolean"
            ? req.body.cancelSubscription
            : undefined,
      });
      res.status(result.duplicate ? 200 : 201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  reconcilePayment = async (req, res, next) => {
    try {
      const result = await this.service.reconcilePayment(req.params.paymentId, {
        requestedBy: req.user?.email || "platform_admin",
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  // ---- Incoming Provider Webhooks ----
  razorpayWebhook = async (req, res, next) => {
    try {
      const signature = req.headers["x-razorpay-signature"] || "";
      const result = await this.service.handleProviderWebhook({
        provider: "RAZORPAY",
        rawBody: req.body,
        signature,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  phonepeWebhook = async (req, res, next) => {
    try {
      const signature = req.headers.authorization || req.headers["x-verify"] || "";
      const result = await this.service.handleProviderWebhook({
        provider: "PHONEPE_PG",
        rawBody: req.body,
        signature,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  cashfreeWebhook = async (req, res, next) => {
    try {
      const signature = req.headers["x-webhook-signature"] || "";
      const timestamp = req.headers["x-webhook-timestamp"] || "";
      const result = await this.service.handleProviderWebhook({
        provider: "CASHFREE",
        rawBody: req.body,
        signature,
        timestamp,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  paytmWebhook = async (req, res, next) => {
    try {
      const signature = req.headers["x-paytm-signature"] || req.headers["x-checksum"] || "";
      const result = await this.service.handleProviderWebhook({
        provider: "PAYTM_PG",
        rawBody: req.body,
        signature,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  testProviderConfig = async (req, res, next) => {
    try {
      const result = await this.service.testProviderConfiguration({
        applicationId: req.params.id,
        provider: req.params.provider,
        environment: req.body?.environment || req.query?.environment || undefined,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  certifyProvider = async (req, res, next) => {
    try {
      const result = await this.service.updateProviderCertification({
        applicationId: req.params.id,
        provider: req.params.provider,
        certificationStatus: req.body?.certificationStatus,
        notes: req.body?.notes,
        actorUserId: req.user?.id || req.user?.email || "platform_admin",
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getSecurityOverview = async (_req, res, next) => {
    try {
      const result = await this.service.getSecurityOverview();
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getProductionReadiness = async (req, res, next) => {
    try {
      const result = await this.service.getProductionReadiness(req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getOperationalHealth = async (_req, res, next) => {
    try {
      const result = await this.service.getOperationalHealth();
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  updateAlertStatus = async (req, res, next) => {
    try {
      const result = await this.service.updateSecurityAlertStatus(
        req.params.id,
        req.body?.status,
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  reconcileStuckPayments = async (req, res, next) => {
    try {
      const result = await this.service.reconcileStuckPayments(
        Number(req.body?.thresholdMinutes) || 15,
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  // ---- Platform Admin API ----
  getDashboard = async (req, res, next) => {
    try {
      const result = await this.service.getDashboardMetrics({
        from: req.query.from,
        to: req.query.to,
        environment: req.query.environment,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  listTransactions = async (req, res, next) => {
    try {
      const result = await this.service.repo.listPayments(req.query || {});
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getTransactionDetail = async (req, res, next) => {
    try {
      const result = await this.service.getTransactionDetail(req.params.paymentId, {
        includeFeeBreakdown: true,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  downloadAdminTransactionPdf = async (req, res, next) => {
    try {
      const detail = await this.service.getTransactionDetail(req.params.paymentId);
      const pdfBuffer = await generatePaymentReceiptPdf({
        payment: detail.payment,
        merchant: detail.merchant,
        application: detail.application,
        refunds: detail.refunds,
        includeProviderIds: true,
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${detail.payment.paymentId}.pdf"`,
      );
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  };

  downloadPublicReceiptPdf = async (req, res, next) => {
    try {
      await this.service.verifyCheckoutAccess(req.params.paymentId, req.query?.access_token);
      const detail = await this.service.getTransactionDetail(req.params.paymentId);
      const pdfBuffer = await generatePaymentReceiptPdf({
        payment: detail.payment,
        merchant: detail.merchant,
        application: null,
        refunds: [],
        includeProviderIds: false,
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${detail.payment.paymentId}-receipt.pdf"`,
      );
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  };

  listMerchants = async (_req, res, next) => {
    try {
      const result = await this.service.listMerchants();
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  createMerchant = async (req, res, next) => {
    try {
      const result = await this.service.createMerchant(req.body || {});
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  updateMerchant = async (req, res, next) => {
    try {
      const result = await this.service.updateMerchant(req.params.id, req.body || {});
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  listApplications = async (req, res, next) => {
    try {
      const result = await this.service.listApplications(req.query || {});
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  createApplication = async (req, res, next) => {
    try {
      const result = await this.service.createApplication(req.body || {});
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  updateApplication = async (req, res, next) => {
    try {
      const result = await this.service.updateApplication(req.params.id, req.body || {});
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  rotateApplicationCredentials = async (req, res, next) => {
    try {
      const result = await this.service.rotateApplicationCredentials(req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  listProviders = async (req, res, next) => {
    try {
      const result = await this.service.listProviderConfigs(req.query || {});
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  configureProvider = async (req, res, next) => {
    try {
      const result = await this.service.configureProvider({
        applicationId: req.params.id,
        provider: req.params.provider,
        input: req.body || {},
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  toggleProviderGlobally = async (req, res, next) => {
    try {
      const result = await this.service.setProviderEnabledGlobally({
        provider: req.params.provider,
        isActive: Boolean(req.body?.isActive),
        actorUserId: req.user?.id || req.user?.email || "platform_admin",
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  deleteProviderConfig = async (req, res, next) => {
    try {
      const result = await this.service.deleteProviderConfig({
        configId: req.params.configId,
        actorUserId: req.user?.id || req.user?.email || "platform_admin",
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  listRefunds = async (req, res, next) => {
    try {
      const result = await this.service.repo.listRefunds(req.query || {});
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  listWebhooks = async (_req, res, next) => {
    try {
      const [incoming, outgoing] = await Promise.all([
        this.service.repo.listWebhookEvents(100),
        this.service.repo.listClientWebhooks(),
      ]);
      res.json({ success: true, data: { incoming, outgoing } });
    } catch (err) {
      next(err);
    }
  };

  retryWebhook = async (req, res, next) => {
    try {
      const result = await this.service.retryClientWebhook(req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}
