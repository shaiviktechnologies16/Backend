import { PaymentMerchantOrmEntity } from "../database/payment-merchant.orm-entity.js";
import { PaymentApplicationOrmEntity } from "../database/payment-application.orm-entity.js";
import { PaymentProviderConfigOrmEntity } from "../database/payment-provider-config.orm-entity.js";
import { PaymentOrmEntity } from "../database/payment.orm-entity.js";
import { PaymentTransactionOrmEntity } from "../database/payment-transaction.orm-entity.js";
import { PaymentAttemptOrmEntity } from "../database/payment-attempt.orm-entity.js";
import { PaymentRefundOrmEntity } from "../database/payment-refund.orm-entity.js";
import { PaymentWebhookEventOrmEntity } from "../database/payment-webhook-event.orm-entity.js";
import { PaymentClientWebhookOrmEntity } from "../database/payment-client-webhook.orm-entity.js";
import { PaymentAuditLogOrmEntity } from "../database/payment-audit-log.orm-entity.js";
import { PaymentSecurityAlertOrmEntity } from "../database/payment-security-alert.orm-entity.js";

export class ShaivikPaymentsRepositoryImpl {
  constructor(dataSource) {
    this.dataSource = dataSource;
  }

  get merchants() {
    return this.dataSource.getRepository(PaymentMerchantOrmEntity);
  }
  get applications() {
    return this.dataSource.getRepository(PaymentApplicationOrmEntity);
  }
  get providerConfigs() {
    return this.dataSource.getRepository(PaymentProviderConfigOrmEntity);
  }
  get payments() {
    return this.dataSource.getRepository(PaymentOrmEntity);
  }
  get transactions() {
    return this.dataSource.getRepository(PaymentTransactionOrmEntity);
  }
  get attempts() {
    return this.dataSource.getRepository(PaymentAttemptOrmEntity);
  }
  get refunds() {
    return this.dataSource.getRepository(PaymentRefundOrmEntity);
  }
  get webhookEvents() {
    return this.dataSource.getRepository(PaymentWebhookEventOrmEntity);
  }
  get clientWebhooks() {
    return this.dataSource.getRepository(PaymentClientWebhookOrmEntity);
  }
  get auditLogs() {
    return this.dataSource.getRepository(PaymentAuditLogOrmEntity);
  }
  get securityAlerts() {
    return this.dataSource.getRepository(PaymentSecurityAlertOrmEntity);
  }

  // Merchants
  async createMerchant(data) {
    return this.merchants.save(this.merchants.create(data));
  }
  async findMerchantById(id) {
    return this.merchants.findOne({ where: { id } });
  }
  async listMerchants() {
    return this.merchants.find({ order: { createdAt: "DESC" } });
  }
  async updateMerchant(id, data) {
    await this.merchants.update({ id }, data);
    return this.findMerchantById(id);
  }

  // Applications
  async createApplication(data) {
    return this.applications.save(this.applications.create(data));
  }
  async findApplicationById(id) {
    return this.applications.findOne({ where: { id } });
  }
  async findApplicationByApiKey(apiKey) {
    return this.applications.findOne({ where: { apiKey } });
  }
  async listApplications(filter = {}) {
    const where = {};
    if (filter.merchantId) where.merchantId = filter.merchantId;
    if (filter.environment) where.environment = filter.environment;
    return this.applications.find({ where, order: { createdAt: "DESC" } });
  }
  async updateApplication(id, data) {
    await this.applications.update({ id }, data);
    return this.findApplicationById(id);
  }

  // Provider Configs
  async findProviderConfig({ applicationId, provider, environment }) {
    const where = { applicationId };
    if (provider) where.provider = provider;
    if (environment) where.environment = environment;
    return this.providerConfigs.findOne({ where });
  }
  async findPrimaryProviderConfig(applicationId) {
    const configs = await this.providerConfigs.find({
      where: { applicationId, isActive: true },
      order: { priority: "ASC", isPrimary: "DESC" },
    });
    return configs.find((c) => c.isPrimary) || configs[0] || null;
  }
  async updateProviderConfigById(id, data) {
    await this.providerConfigs.update({ id }, data);
    return this.providerConfigs.findOne({ where: { id } });
  }
  async findProviderConfigById(id) {
    return this.providerConfigs.findOne({ where: { id } });
  }
  async deleteProviderConfigById(id) {
    return this.providerConfigs.delete({ id });
  }
  async listProviderConfigs(filter = {}) {
    const where = {};
    if (filter.applicationId) where.applicationId = filter.applicationId;
    if (filter.provider) where.provider = filter.provider;
    return this.providerConfigs.find({ where, order: { createdAt: "DESC" } });
  }
  async upsertProviderConfig({ applicationId, provider, environment }, data) {
    const existing = await this.findProviderConfig({ applicationId, provider, environment });
    if (existing) {
      await this.providerConfigs.update({ id: existing.id }, data);
      return this.providerConfigs.findOne({ where: { id: existing.id } });
    }
    return this.providerConfigs.save(
      this.providerConfigs.create({ applicationId, provider, environment, ...data }),
    );
  }

  // Payments
  async createPayment(data) {
    return this.payments.save(this.payments.create(data));
  }
  async findPaymentByPublicId(paymentId) {
    return this.payments.findOne({ where: { paymentId } });
  }
  async findPaymentScoped({ paymentId, applicationId, merchantId }) {
    const where = { paymentId };
    if (applicationId) where.applicationId = applicationId;
    if (merchantId) where.merchantId = merchantId;
    return this.payments.findOne({ where });
  }
  async findPaymentByIdempotencyKey(applicationId, idempotencyKey) {
    if (!applicationId || !idempotencyKey) return null;
    return this.payments.findOne({ where: { applicationId, idempotencyKey } });
  }
  async getDailyVolume({ applicationId, since }) {
    const row = await this.payments
      .createQueryBuilder("p")
      .select("COALESCE(SUM(p.amount), 0)", "total")
      .where("p.application_id = :applicationId", { applicationId })
      .andWhere("p.created_at >= :since", { since })
      .andWhere("p.status NOT IN ('FAILED','CANCELLED','EXPIRED')")
      .getRawOne();
    return Number(row?.total || 0);
  }
  async getDailyRefundVolume({ applicationId, since }) {
    const row = await this.refunds
      .createQueryBuilder("r")
      .select("COALESCE(SUM(r.amount), 0)", "total")
      .where("r.application_id = :applicationId", { applicationId })
      .andWhere("r.created_at >= :since", { since })
      .andWhere("r.status != 'FAILED'")
      .getRawOne();
    return Number(row?.total || 0);
  }
  async findPaymentByProviderOrderId(providerOrderId) {
    return this.payments.findOne({ where: { providerOrderId } });
  }
  async findPaymentByReference(applicationId, referenceId) {
    if (!referenceId) return null;
    return this.payments.findOne({ where: { applicationId, referenceId } });
  }
  async updatePaymentByPublicId(paymentId, data) {
    await this.payments.update({ paymentId }, data);
    return this.findPaymentByPublicId(paymentId);
  }
  async listPayments(filters = {}) {
    const qb = this.payments.createQueryBuilder("p");
    if (filters.merchantId) qb.andWhere("p.merchant_id = :merchantId", { merchantId: filters.merchantId });
    if (filters.applicationId) qb.andWhere("p.application_id = :applicationId", { applicationId: filters.applicationId });
    if (filters.paymentId) qb.andWhere("p.payment_id ILIKE :paymentId", { paymentId: `%${filters.paymentId}%` });
    if (filters.referenceId) qb.andWhere("p.reference_id ILIKE :referenceId", { referenceId: `%${filters.referenceId}%` });
    if (filters.status) qb.andWhere("p.status = :status", { status: filters.status });
    if (filters.provider) qb.andWhere("p.provider = :provider", { provider: filters.provider });
    if (filters.paymentMethod) qb.andWhere("p.payment_method = :paymentMethod", { paymentMethod: filters.paymentMethod });
    if (filters.environment) qb.andWhere("p.environment = :environment", { environment: filters.environment });
    if (filters.from) qb.andWhere("p.created_at >= :from", { from: new Date(filters.from) });
    if (filters.to) qb.andWhere("p.created_at <= :to", { to: new Date(filters.to) });
    if (filters.minAmount !== undefined && filters.minAmount !== "") qb.andWhere("p.amount >= :minAmount", { minAmount: Number(filters.minAmount) });
    if (filters.maxAmount !== undefined && filters.maxAmount !== "") qb.andWhere("p.amount <= :maxAmount", { maxAmount: Number(filters.maxAmount) });
    if (String(filters.stuck) === "true") {
      const cutoff = new Date(Date.now() - (Number(filters.stuckMinutes) || 15) * 60 * 1000);
      qb.andWhere("p.status IN ('INITIATED','PROCESSING')");
      qb.andWhere("p.updated_at <= :cutoff", { cutoff });
    }

    qb.orderBy("p.created_at", "DESC");
    const limit = Math.min(Math.max(Number(filters.limit) || 50, 1), 200);
    const offset = Math.max(Number(filters.offset) || 0, 0);
    qb.take(limit).skip(offset);
    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }

  // Transactions
  async createTransaction(data) {
    return this.transactions.save(this.transactions.create(data));
  }
  async listTransactionsForPayment(paymentId) {
    return this.transactions.find({
      where: { paymentId },
      order: { createdAt: "DESC" },
    });
  }

  // Payment Attempts
  async createAttempt(data) {
    return this.attempts.save(this.attempts.create(data));
  }
  async updateAttempt(id, data) {
    await this.attempts.update({ id }, data);
    return this.attempts.findOne({ where: { id } });
  }
  async listAttemptsForPayment(paymentId) {
    return this.attempts.find({
      where: { paymentId },
      order: { attemptNumber: "ASC" },
    });
  }
  async listAllAttempts(limit = 500) {
    return this.attempts.find({ order: { startedAt: "DESC" }, take: limit });
  }

  // Refunds
  async createRefund(data) {
    return this.refunds.save(this.refunds.create(data));
  }
  /**
   * Atomically locks the payment row (SELECT ... FOR UPDATE), recalculates the
   * already-refunded + in-flight reserved total, validates the requested refund
   * amount, and reserves a PROCESSING refund record before returning.
   */
  async reserveRefundAtomically({
    paymentId,
    applicationIdScope = null,
    amount = null,
    hasExplicitAmount = false,
    refundId,
    reason = null,
    requestedBy = "api",
    idempotencyKey = null,
    validStatuses = ["SUCCESS", "PARTIALLY_REFUNDED"],
  }) {
    return this.dataSource.transaction(async (manager) => {
      const paymentRepo = manager.getRepository(PaymentOrmEntity);
      const refundRepo = manager.getRepository(PaymentRefundOrmEntity);

      const qb = paymentRepo
        .createQueryBuilder("p")
        .setLock("pessimistic_write")
        .where("p.payment_id = :paymentId", { paymentId });
      if (applicationIdScope) {
        qb.andWhere("p.application_id = :applicationIdScope", { applicationIdScope });
      }
      const payment = await qb.getOne();
      if (!payment) {
        return { error: "PAYMENT_NOT_FOUND" };
      }

      if (idempotencyKey) {
        const existing = await refundRepo.findOne({
          where: { paymentId: payment.paymentId, idempotencyKey },
        });
        if (existing) {
          return { duplicate: true, refund: existing, payment };
        }
      }

      if (!validStatuses.includes(payment.status)) {
        return { error: "PAYMENT_NOT_REFUNDABLE", status: payment.status };
      }

      const activeRefunds = await refundRepo.find({
        where: { paymentId: payment.paymentId },
      });
      const reservedOrSucceeded = Math.round(
        activeRefunds
          .filter((r) => String(r.status || "").toUpperCase() !== "FAILED")
          .reduce((sum, r) => sum + Number(r.amount || 0), 0) * 100,
      ) / 100;
      const recordedRefunded = Math.round(Number(payment.refundedAmount || 0) * 100) / 100;
      const effectiveRefunded = Math.max(reservedOrSucceeded, recordedRefunded);

      const totalAmount = Math.round(Number(payment.amount) * 100) / 100;
      const remaining = Math.round((totalAmount - effectiveRefunded) * 100) / 100;
      const refundAmount = hasExplicitAmount
        ? Math.round(Number(amount) * 100) / 100
        : remaining;

      if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > remaining) {
        return { error: "INVALID_REFUND_AMOUNT", remaining };
      }

      const reserved = await refundRepo.save(
        refundRepo.create({
          refundId,
          paymentUuid: payment.id,
          paymentId: payment.paymentId,
          merchantId: payment.merchantId,
          applicationId: payment.applicationId,
          provider: payment.provider,
          providerRefundId: null,
          amount: refundAmount,
          currency: payment.currency,
          status: "PROCESSING",
          reason: reason || null,
          requestedBy,
          idempotencyKey: idempotencyKey || null,
          rawResponse: null,
        }),
      );

      return {
        payment,
        refund: reserved,
        alreadyRefunded: recordedRefunded,
        refundAmount,
        totalAmount,
      };
    });
  }
  async findRefundByIdempotencyKey(paymentId, idempotencyKey) {
    if (!idempotencyKey) return null;
    return this.refunds.findOne({ where: { paymentId, idempotencyKey } });
  }
  async findRefundByProviderRefundId(providerRefundId) {
    if (!providerRefundId) return null;
    return this.refunds.findOne({ where: { providerRefundId } });
  }
  async updateRefund(id, data) {
    await this.refunds.update({ id }, data);
    return this.refunds.findOne({ where: { id } });
  }
  async listRefunds(filter = {}) {
    const where = {};
    if (filter.paymentId) where.paymentId = filter.paymentId;
    if (filter.merchantId) where.merchantId = filter.merchantId;
    if (filter.applicationId) where.applicationId = filter.applicationId;
    return this.refunds.find({ where, order: { createdAt: "DESC" }, take: 200 });
  }

  // Incoming Provider Webhook Events (idempotent)
  async findWebhookEvent(provider, eventId) {
    return this.webhookEvents.findOne({ where: { provider, eventId } });
  }
  async createWebhookEvent(data) {
    return this.webhookEvents.save(this.webhookEvents.create(data));
  }
  async updateWebhookEvent(id, data) {
    await this.webhookEvents.update({ id }, data);
    return this.webhookEvents.findOne({ where: { id } });
  }
  async listWebhookEvents(limit = 100) {
    return this.webhookEvents.find({ order: { receivedAt: "DESC" }, take: limit });
  }

  // Outgoing Client Webhooks
  async createClientWebhook(data) {
    return this.clientWebhooks.save(this.clientWebhooks.create(data));
  }
  async findClientWebhookById(id) {
    return this.clientWebhooks.findOne({ where: { id } });
  }
  async updateClientWebhook(id, data) {
    await this.clientWebhooks.update({ id }, data);
    return this.findClientWebhookById(id);
  }
  async listClientWebhooks(filter = {}) {
    const where = {};
    if (filter.paymentId) where.paymentId = filter.paymentId;
    if (filter.applicationId) where.applicationId = filter.applicationId;
    if (filter.status) where.status = filter.status;
    return this.clientWebhooks.find({ where, order: { createdAt: "DESC" }, take: 200 });
  }
  async listDueClientWebhooks(limit = 50) {
    return this.clientWebhooks
      .createQueryBuilder("w")
      .where("w.status = :status", { status: "FAILED" })
      .andWhere("w.attempts < w.max_attempts")
      .andWhere("w.next_retry_at IS NOT NULL")
      .andWhere("w.next_retry_at <= :now", { now: new Date() })
      .orderBy("w.next_retry_at", "ASC")
      .take(limit)
      .getMany();
  }

  // Immutable Audit Logs (append-only — no update/delete methods)
  async createAuditLog(data) {
    return this.auditLogs.save(this.auditLogs.create(data));
  }
  async listAuditLogs(filter = {}) {
    const where = {};
    if (filter.applicationId) where.applicationId = filter.applicationId;
    if (filter.merchantId) where.merchantId = filter.merchantId;
    if (filter.paymentId) where.paymentId = filter.paymentId;
    if (filter.action) where.action = filter.action;
    const limit = Math.min(Math.max(Number(filter.limit) || 100, 1), 200);
    return this.auditLogs.find({ where, order: { createdAt: "DESC" }, take: limit });
  }

  // Persisted Security Alerts
  async createSecurityAlert(data) {
    return this.securityAlerts.save(this.securityAlerts.create(data));
  }
  async listSecurityAlerts(filter = {}) {
    const where = {};
    if (filter.status) where.status = filter.status;
    if (filter.applicationId) where.applicationId = filter.applicationId;
    if (filter.severity) where.severity = filter.severity;
    return this.securityAlerts.find({ where, order: { createdAt: "DESC" }, take: 100 });
  }
  async updateSecurityAlertStatus(id, status) {
    const allowed = ["OPEN", "ACKNOWLEDGED", "RESOLVED"];
    const next = allowed.includes(String(status).toUpperCase()) ? String(status).toUpperCase() : "OPEN";
    await this.securityAlerts.update(
      { id },
      { status: next, ...(next === "RESOLVED" ? { resolvedAt: new Date() } : {}) },
    );
    return this.securityAlerts.findOne({ where: { id } });
  }
  async listStuckPayments(thresholdMinutes = 15, limit = 50) {
    const cutoff = new Date(Date.now() - thresholdMinutes * 60 * 1000);
    return this.payments
      .createQueryBuilder("p")
      .where("p.status IN ('INITIATED','PROCESSING')")
      .andWhere("p.updated_at <= :cutoff", { cutoff })
      .orderBy("p.updated_at", "ASC")
      .take(limit)
      .getMany();
  }
}
