import { Router } from "express";
import {
  createPaymentOrderValidator,
  verifyPaymentValidator,
} from "../validators/payment.validator.js";

export function createPaymentRoutes({ paymentController, middleware = [] }) {
  const router = Router();
  if (middleware.length === 0) {
    throw new Error("Payment routes require authenticated workspace context.");
  }

  router.post("/webhook", paymentController.webhook);

  if (middleware.length > 0) {
    router.use(...middleware);
  }

  router.post(
    "/subscription-checkout",
    paymentController.createSubscriptionCheckout,
  );

  router.post(
    "/subscription-checkout/confirm",
    paymentController.confirmSubscriptionCheckout,
  );

  router.post(
    "/create-order",
    createPaymentOrderValidator,
    paymentController.createOrder,
  );

  router.post(
    "/verify",
    verifyPaymentValidator,
    paymentController.verifyPayment,
  );

  router.post(
    "/verify-payment",
    verifyPaymentValidator,
    paymentController.verifyPayment,
  );

  return router;
}
