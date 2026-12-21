/**
 * Processor-independent UPI payment provider contract.
 * Customer-facing flows interact strictly with Shaivik Payments UPI concepts
 * (paymentMethod = UPI, paymentChannel = GPAY | PHONEPE | PAYTM | BHIM | OTHER_UPI | UPI_QR).
 * Concrete processors (Razorpay UPI, PhonePe PG, Cashfree UPI, etc.) implement this contract.
 */
export class UpiPaymentProvider {
  get providerName() {
    throw new Error("UpiPaymentProvider.providerName must be implemented.");
  }

  /**
   * @param {object} _input - { paymentId, amountPaise, currency, referenceId, description, customer, metadata }
   */
  async createPayment(_input) {
    throw new Error("UpiPaymentProvider.createPayment must be implemented.");
  }

  /**
   * @param {string} _paymentId
   * @param {string} _app - GPAY | PHONEPE | PAYTM | BHIM | OTHER_UPI
   * @param {object} [_context]
   */
  async createIntent(_paymentId, _app, _context) {
    throw new Error("UpiPaymentProvider.createIntent must be implemented.");
  }

  /**
   * Generates a dynamic, payment-bound UPI QR code through the configured processor.
   * Never returns a static personal UPI QR.
   * @param {string} _paymentId
   * @param {object} [_context]
   */
  async createQr(_paymentId, _context) {
    throw new Error("UpiPaymentProvider.createQr must be implemented.");
  }

  /**
   * @param {string} _providerPaymentId
   */
  async getStatus(_providerPaymentId) {
    throw new Error("UpiPaymentProvider.getStatus must be implemented.");
  }

  /**
   * @param {object} _input - { providerPaymentId, amountPaise, amount, currency, reason, notes }
   */
  async refund(_input) {
    throw new Error("UpiPaymentProvider.refund must be implemented.");
  }

  /**
   * @param {Buffer|string} _payload
   * @param {string} _signature
   */
  async verifyWebhook(_payload, _signature) {
    throw new Error("UpiPaymentProvider.verifyWebhook must be implemented.");
  }
}
