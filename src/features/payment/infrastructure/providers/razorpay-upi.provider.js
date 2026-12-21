import { RazorpayPaymentProvider } from "./razorpay-payment.provider.js";

export const RAZORPAY_CAPABILITIES = Object.freeze({
  upiIntent: true,
  dynamicQr: true,
  refunds: true,
  partialRefunds: true,
  webhooks: true,
});

export class RazorpayUpiProvider extends RazorpayPaymentProvider {
  constructor(options = {}) {
    super(options);
  }

  get capabilities() {
    return RAZORPAY_CAPABILITIES;
  }
}
