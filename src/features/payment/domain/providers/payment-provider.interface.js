/**
 * Provider-independent payment gateway contract.
 * All payment provider adapters (Razorpay, Cashfree, PhonePe, Paytm) extend this base class.
 */
export class PaymentProvider {
  get providerName() {
    throw new Error("PaymentProvider.providerName must be implemented.");
  }

  /**
   * @param {object} _input - { paymentId, amount, currency, referenceId, description, customer, metadata }
   * @returns {Promise<{ providerOrderId: string, providerKeyId?: string, amount: number, currency: string, status: string, raw?: object }>}
   */
  async createPayment(_input) {
    throw new Error("PaymentProvider.createPayment must be implemented.");
  }

  /**
   * @param {string} _paymentId
   * @param {string} _app - GPAY | PHONEPE | PAYTM | OTHER
   * @param {object} [_context]
   * @returns {Promise<{ app: string, intentUrl?: string, qrData?: string, checkoutConfig?: object, providerOrderId?: string }>}
   */
  async createUpiIntent(_paymentId, _app, _context) {
    throw new Error("PaymentProvider.createUpiIntent must be implemented.");
  }

  /**
   * @param {object} _input - { providerOrderId, providerPaymentId, signature, expectedAmount, expectedCurrency }
   * @returns {Promise<{ verified: boolean, status: string, providerPaymentId: string, method?: string, upiApp?: string, failureReason?: string, raw?: object }>}
   */
  async verifyPayment(_input) {
    throw new Error("PaymentProvider.verifyPayment must be implemented.");
  }

  /**
   * @param {string} _providerPaymentId
   * @returns {Promise<{ status: string, amount?: number, currency?: string, method?: string, upiApp?: string, failureReason?: string, raw?: object }>}
   */
  async getPaymentStatus(_providerPaymentId) {
    throw new Error("PaymentProvider.getPaymentStatus must be implemented.");
  }

  /**
   * @param {object} _input - { providerPaymentId, amount, currency, reason, notes }
   * @returns {Promise<{ providerRefundId: string, status: string, amount: number, currency: string, raw?: object }>}
   */
  async refund(_input) {
    throw new Error("PaymentProvider.refund must be implemented.");
  }

  /**
   * @param {Buffer|string} _payload
   * @param {string} _signature
   * @returns {Promise<{ eventId: string, eventType: string, shaivikStatus: string|null, providerOrderId?: string, providerPaymentId?: string, providerRefundId?: string, amount?: number, currency?: string, method?: string, upiApp?: string, failureReason?: string, raw: object }>}
   */
  async verifyWebhook(_payload, _signature) {
    throw new Error("PaymentProvider.verifyWebhook must be implemented.");
  }
}
