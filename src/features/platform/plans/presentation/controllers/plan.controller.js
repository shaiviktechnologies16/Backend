import fs from "fs";
import path from "path";

export class PlanController {
  constructor({
    createPlanUseCase,
    getPlanUseCase,
    getPlansUseCase,
    updatePlanUseCase,
    deletePlanUseCase,
    updatePlanUsageLimitUseCase,
    updatePlanModelsUseCase,
    assignPlanToOrganizationUseCase,
    entitlementService,
    invoiceService,
  }) {
    this.createPlanUseCase = createPlanUseCase;
    this.getPlanUseCase = getPlanUseCase;
    this.getPlansUseCase = getPlansUseCase;
    this.updatePlanUseCase = updatePlanUseCase;
    this.deletePlanUseCase = deletePlanUseCase;
    this.updatePlanUsageLimitUseCase = updatePlanUsageLimitUseCase;
    this.updatePlanModelsUseCase = updatePlanModelsUseCase;
    this.assignPlanToOrganizationUseCase = assignPlanToOrganizationUseCase;
    this.entitlementService = entitlementService;
    this.invoiceService = invoiceService;
  }

  getPlans = async (req, res, next) => {
    try {
      const data = await this.getPlansUseCase.execute();

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  getPlan = async (req, res, next) => {
    try {
      const data = await this.getPlanUseCase.execute(req.params.id);

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  createPlan = async (req, res, next) => {
    try {
      const data = await this.createPlanUseCase.execute(req.body);

      res.status(201).json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  updatePlan = async (req, res, next) => {
    try {
      const data = await this.updatePlanUseCase.execute(
        req.params.id,
        req.body,
      );

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  deletePlan = async (req, res, next) => {
    try {
      const data = await this.deletePlanUseCase.execute(req.params.id);

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  updateUsageLimit = async (req, res, next) => {
    try {
      const data = await this.updatePlanUsageLimitUseCase.execute(
        req.params.id,
        req.body,
      );

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  updatePlanModels = async (req, res, next) => {
    try {
      const data = await this.updatePlanModelsUseCase.execute(
        req.params.id,
        req.body.aiModelIds,
      );

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  assignPlanToOrganization = async (req, res, next) => {
    try {
      const data = await this.assignPlanToOrganizationUseCase.execute(
        req.params.organizationId,
        req.body.planId,
      );

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  getSubscription = async (req, res, next) => {
    try {
      const organizationId = req.params.organizationId;
      const data =
        await this.entitlementService.getEntitlements(organizationId);

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  changeSubscription = async (req, res, next) => {
    try {
      const organizationId = req.params.organizationId;
      const {
        planId,
        targetPlanId,
        billingInterval,
      } = req.body;
      const effectivePlanId = planId || targetPlanId;

      if (!effectivePlanId) {
        return res.status(400).json({
          success: false,
          error: {
            code: "INVALID_PLAN_ID",
            message: "Plan ID is required.",
          },
        });
      }

      const targetPlan = await this.getPlanUseCase.execute(effectivePlanId);
      const monthlyPrice = Number(targetPlan.priceMonthly ?? 0);
      const priceForInterval =
        billingInterval === "YEARLY"
          ? Number(targetPlan.priceYearly ?? 0) || Math.round(monthlyPrice * 12 * 0.8)
          : billingInterval === "QUARTERLY"
            ? Math.round(monthlyPrice * 3 * 0.9)
            : monthlyPrice;
      const targetPlanCode = targetPlan.code?.toUpperCase();
      const targetPlanName = targetPlan.name?.toUpperCase();
      const isFreePlan =
        (targetPlanCode === "FREE" ||
          targetPlanCode === "F-00" ||
          targetPlanName === "FREE") &&
        priceForInterval <= 0;

      if (!isFreePlan) {
        return res.status(402).json({
          success: false,
          error: {
            code: "PAYMENT_REQUIRED",
            message:
              "Paid plans must be activated through a captured Razorpay payment.",
          },
        });
      }

      const data = await this.entitlementService.changeSubscription(
        organizationId,
        effectivePlanId,
        billingInterval,
      );

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  getInvoices = async (req, res, next) => {
    try {
      const organizationId = req.params.organizationId;
      if (!this.invoiceService) {
        return res.json({ success: true, data: [] });
      }

      const data =
        await this.invoiceService.getInvoicesByOrganizationId(organizationId);

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  downloadInvoice = async (req, res, next) => {
    try {
      const { organizationId, invoiceId } = req.params;
      if (!this.invoiceService) {
        return res.status(404).json({
          success: false,
          error: {
            code: "INVOICE_NOT_FOUND",
            message: "Invoice service unavailable.",
          },
        });
      }

      const invoice = await this.invoiceService.getInvoiceById(
        invoiceId,
        organizationId,
      );

      if (!invoice) {
        return res.status(404).json({
          success: false,
          error: {
            code: "INVOICE_NOT_FOUND",
            message: "Invoice record not found for this organization.",
          },
        });
      }

      let pdfBuffer = null;
      const fullPath = invoice.pdf_path
        ? path.resolve(process.cwd(), invoice.pdf_path.replace(/^\//, ""))
        : null;

      if (fullPath && fs.existsSync(fullPath)) {
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${invoice.invoice_number || "Invoice"}.pdf"`,
        );
        fs.createReadStream(fullPath).pipe(res);
        return;
      }

      if (typeof this.invoiceService.regeneratePdfForInvoice === "function") {
        pdfBuffer = await this.invoiceService.regeneratePdfForInvoice(invoice);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${invoice.invoice_number || "Invoice"}.pdf"`,
        );
        res.send(pdfBuffer);
        return;
      }

      return res.status(404).json({
        success: false,
        error: {
          code: "FILE_NOT_FOUND",
          message: "Invoice PDF file not found on server.",
        },
      });
    } catch (error) {
      next(error);
    }
  };

  resendInvoiceWhatsapp = async (req, res, next) => {
    try {
      const { organizationId, invoiceId } = req.params;
      if (!this.invoiceService) {
        return res.status(400).json({
          success: false,
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Invoice service unavailable.",
          },
        });
      }

      const result = await this.invoiceService.resendInvoiceToWhatsapp(
        invoiceId,
        organizationId,
      );

      if (!result.success) {
        return res.status(400).json({
          success: false,
          error: {
            code: "WHATSAPP_DELIVERY_FAILED",
            message: result.error || "Failed to resend invoice to WhatsApp.",
          },
          data: result.invoice,
        });
      }

      res.json({
        success: true,
        data: result.invoice,
        message: "Invoice successfully sent to WhatsApp.",
      });
    } catch (error) {
      next(error);
    }
  };

  resetSubscriptionDev = async (req, res, next) => {
    try {
      const isDevEnv =
        process.env.NODE_ENV === "development" ||
        !process.env.NODE_ENV ||
        process.env.NODE_ENV !== "production";

      if (!isDevEnv) {
        return res.status(403).json({
          success: false,
          error: {
            code: "FORBIDDEN_IN_PRODUCTION",
            message:
              "Development subscription reset is only available in local development mode.",
          },
        });
      }

      const organizationId = req.params.organizationId;
      const result =
        await this.entitlementService.resetDevSubscription(organizationId);

      res.json({
        success: true,
        message: result.message,
        data: {
          plan: result.plan,
        },
      });
    } catch (error) {
      next(error);
    }
  };
}
