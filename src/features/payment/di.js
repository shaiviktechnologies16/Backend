import { PaymentOrderRepositoryImpl } from "./infrastructure/repositories/payment-order.repository.impl.js";
import { CreatePaymentOrderUseCase } from "./application/use-cases/create-payment-order.usecase.js";
import { VerifyPaymentUseCase } from "./application/use-cases/verify-payment.usecase.js";
import { HandleRazorpayWebhookUseCase } from "./application/use-cases/handle-razorpay-webhook.usecase.js";
import { PaymentController } from "./presentation/controllers/payment.controller.js";
import { ShaivikPaymentsRepositoryImpl } from "./infrastructure/repositories/shaivik-payments.repository.impl.js";
import { PaymentProviderFactory } from "./infrastructure/providers/payment-provider.factory.js";
import { PaymentEncryptionService } from "./infrastructure/services/payment-encryption.service.js";
import { ShaivikPaymentsService } from "./application/services/shaivik-payments.service.js";
import { ShaivikPaymentsController } from "./presentation/controllers/shaivik-payments.controller.js";
import { createPaymentApiAuthMiddleware } from "./presentation/middleware/payment-api-auth.middleware.js";

export function createPaymentModule({
  dataSource,
  planRepository,
  entitlementService,
  getPlatformConfigUseCase,
  invoiceService,
}) {
  const paymentOrderRepository = new PaymentOrderRepositoryImpl(dataSource);

  const createPaymentOrderUseCase = new CreatePaymentOrderUseCase({
    planRepository,
    paymentOrderRepository,
    getPlatformConfigUseCase,
    entitlementService,
  });

  const verifyPaymentUseCase = new VerifyPaymentUseCase({
    paymentOrderRepository,
    entitlementService,
    getPlatformConfigUseCase,
    invoiceService,
  });

  const handleRazorpayWebhookUseCase = new HandleRazorpayWebhookUseCase({
    paymentOrderRepository,
    entitlementService,
    invoiceService,
  });

  // Reusable Shaivik Payments Layer
  const shaivikPaymentsRepository = new ShaivikPaymentsRepositoryImpl(dataSource);
  const paymentProviderFactory = new PaymentProviderFactory();
  const paymentEncryptionService = new PaymentEncryptionService();
  const shaivikPaymentsService = new ShaivikPaymentsService({
    repository: shaivikPaymentsRepository,
    providerFactory: paymentProviderFactory,
    encryptionService: paymentEncryptionService,
    onPaymentSuccess: async (payment) => {
      if (
        payment?.metadata?.source !== "workspace_subscription" ||
        payment?.metadata?.subscriptionActivated ||
        !entitlementService
      ) {
        return;
      }
      const { organizationId, planId, billingInterval = "MONTHLY" } = payment.metadata;
      if (!organizationId || !planId) return;
      if (entitlementService.changeSubscriptionForShaivikPayment) {
        await entitlementService.changeSubscriptionForShaivikPayment(
          payment.id,
          organizationId,
          planId,
          billingInterval,
        );
      } else {
        await entitlementService.changeSubscription(
          organizationId,
          planId,
          billingInterval,
        );
      }
      await shaivikPaymentsRepository.updatePaymentByPublicId(payment.paymentId, {
        metadata: {
          ...payment.metadata,
          subscriptionActivated: true,
          subscriptionActivatedAt: new Date().toISOString(),
        },
      });

      if (invoiceService?.generateAndDeliverInvoice) {
        invoiceService
          .generateAndDeliverInvoice({
            organizationId,
            paymentOrderId: null,
            razorpayOrderId: payment.providerOrderId || null,
            razorpayPaymentId: payment.providerPaymentId || payment.paymentId,
            planId,
            billingInterval,
            skipLegacyPaymentOrderLookup: true,
            amountOverride: Number(payment.amount),
            currencyOverride: payment.currency || "INR",
            paymentDateOverride: payment.paidAt || payment.updatedAt || new Date(),
          })
          .catch((err) => {
            console.error(
              "[SHAIVIK PAY INVOICE GENERATION ERROR]",
              err?.message || err,
            );
          });
      }
    },
    onPaymentRefunded: async (payment) => {
      if (
        payment?.metadata?.source !== "workspace_subscription" ||
        payment?.metadata?.subscriptionRevoked ||
        !entitlementService?.revokeSubscriptionForRefund
      ) {
        return;
      }
      const { organizationId, planId = null } = payment.metadata;
      if (!organizationId) return;
      const result = await entitlementService.revokeSubscriptionForRefund({
        organizationId,
        planId,
      });
      await shaivikPaymentsRepository.updatePaymentByPublicId(payment.paymentId, {
        metadata: {
          ...payment.metadata,
          subscriptionRevoked: true,
          subscriptionRevokedAt: new Date().toISOString(),
          subscriptionRevokedToPlan: result?.planCode || "FREE",
        },
      });
    },
  });
  const paymentController = new PaymentController({
    createPaymentOrderUseCase,
    verifyPaymentUseCase,
    handleRazorpayWebhookUseCase,
    shaivikPaymentsService,
    shaivikPaymentsRepository,
    planRepository,
    entitlementService,
    invoiceService,
  });
  const shaivikPaymentsController = new ShaivikPaymentsController({
    shaivikPaymentsService,
  });
  const paymentApiAuthMiddleware = createPaymentApiAuthMiddleware({
    shaivikPaymentsService,
  });

  return {
    paymentOrderRepository,
    createPaymentOrderUseCase,
    verifyPaymentUseCase,
    handleRazorpayWebhookUseCase,
    paymentController,
    shaivikPaymentsRepository,
    paymentProviderFactory,
    paymentEncryptionService,
    shaivikPaymentsService,
    shaivikPaymentsController,
    paymentApiAuthMiddleware,
  };
}
