import path from "path";
import { fileURLToPath } from "url";
import "reflect-metadata";
import fs from "fs";
import pg from "pg";
import envConfig from "../config/env.config.js";
import { DataSource } from "typeorm";

// Ensure node-postgres binds JavaScript Date objects as UTC
pg.defaults.parseInputDatesAsUTC = true;

// Ensure TIMESTAMP WITHOUT TIME ZONE (OID 1114) values are parsed as UTC
pg.types.setTypeParser(1114, (stringValue) => {
  if (!stringValue) return null;
  const isoUtc = stringValue.includes("T")
    ? (stringValue.endsWith("Z") ? stringValue : stringValue + "Z")
    : stringValue.replace(" ", "T") + "Z";
  return new Date(isoUtc);
});

import { UserOrm } from "./entities/user.orm.js";
import { RoleOrm } from "./entities/role.orm.js";
import { PermissionOrm } from "./entities/permission.orm.js";
import { RolePermissionOrm } from "./entities/role-permission.orm.js";
import { UserPermissionOrm } from "./entities/user-permission.orm.js";
import { OrganizationOrmEntity } from "../features/organization/infrastructure/database/organization.orm-entity.js";
import { OrganizationMemberOrmEntity } from "../features/organization-member/infrastructure/database/organization-member.orm-entity.js";
import { OrganizationInvitationOrm } from "./entities/organization-invitation.orm.js";
import { ProjectOrmEntity } from "../features/project/infrastructure/database/project.orm-entity.js";
import { ProjectMemberOrmEntity } from "../features/project-member/infrastructure/database/project-member.orm-entity.js";
import { AgentOrmEntity } from "../features/agent/infrastructure/database/agent.orm-entity.js";
import { ConversationOrm } from "./entities/conversation.orm.js";
import { MessageOrm } from "./entities/message.orm.js";
import { ConversationLearningSignalOrm } from "./entities/conversation-learning-signal.orm.js";
import { AISettingsOrmEntity } from "../features/organization/ai-settings/infrastructure/database/ai-settings.orm-entity.js";
import { AIModelOrmEntity } from "../features/platform/ai-models/infrastructure/database/ai-model.orm-entity.js";
import { OrganizationModelAccessOrmEntity } from "../features/platform/ai-models/infrastructure/database/organization-model-access.orm-entity.js";
import { CompanyProfileOrmEntity } from "../features/workspace/company/infrastructure/database/company-profile.orm-entity.js";
import { WorkspaceSettingsOrmEntity } from "../features/workspace/settings/infrastructure/database/workspace-settings.orm-entity.js";
import { WorkspaceMemberOrmEntity } from "../features/workspace/members/infrastructure/database/workspace-member.orm-entity.js";
import { AdminSessionOrm } from "../features/admin/admin-auth/infrastructure/database/admin-session.orm.js";
import { PasswordResetTokenOrm } from "../features/admin/admin-auth/infrastructure/database/password-reset-token.orm.js";
import { KnowledgeSourceOrmEntity } from "../features/knowledge/infrastructure/database/knowledge-source.orm-entity.js";
import { KnowledgeChunkOrmEntity } from "../features/knowledge/infrastructure/database/knowledge-chunk.orm-entity.js";
import { UploadOrmEntity } from "../features/upload/infrastructure/database/upload.orm-entity.js";
import { AgentToolOrmEntity } from "../features/agent-tool/infrastructure/database/agent-tool.orm-entity.js";
import { LeadOrmEntity } from "../features/lead/infrastructure/database/lead.orm-entity.js";
import { WorkspaceApiKeyOrmEntity } from "../features/workspace/api-keys/infrastructure/database/workspace-api-key.orm-entity.js";
import { PlatformApiKeyOrmEntity } from "../features/platform/api-keys/infrastructure/database/platform-api-key.orm-entity.js";
import { PlatformConfigOrmEntity } from "../features/platform/config/infrastructure/database/platform-config.orm-entity.js";
import { UsageOrm } from "./entities/usage.orm.js";
import { PlanOrmEntity } from "../features/platform/plans/infrastructure/database/plan.orm-entity.js";
import { PlanUsageLimitOrmEntity } from "../features/platform/plans/infrastructure/database/plan-usage-limit.orm-entity.js";
import { PlanFeatureOrmEntity } from "../features/platform/plans/infrastructure/database/plan-feature.orm-entity.js";
import { SubscriptionOrmEntity } from "../features/platform/plans/infrastructure/database/subscription.orm-entity.js";
import { TtsJobOrm } from "../features/tts/domain/entities/tts-job.entity.js";
import { WhatsappConnectionOrmEntity } from "../features/whatsapp/infrastructure/database/whatsapp-connection.orm-entity.js";
import { EnquiryNotificationRecipientOrmEntity } from "../features/organization-member/infrastructure/database/enquiry-notification-recipient.orm-entity.js";
import { PlatformWhatsappConnectionOrmEntity } from "../features/whatsapp/infrastructure/database/platform-whatsapp-connection.orm-entity.js";
import { OrganizationFeatureAccessOrmEntity } from "../features/platform/organization-feature-access/infrastructure/database/organization-feature-access.orm-entity.js";
import { PaymentOrderOrmEntity } from "../features/payment/infrastructure/database/payment-order.orm-entity.js";
import { PaymentMerchantOrmEntity } from "../features/payment/infrastructure/database/payment-merchant.orm-entity.js";
import { PaymentApplicationOrmEntity } from "../features/payment/infrastructure/database/payment-application.orm-entity.js";
import { PaymentProviderConfigOrmEntity } from "../features/payment/infrastructure/database/payment-provider-config.orm-entity.js";
import { PaymentOrmEntity } from "../features/payment/infrastructure/database/payment.orm-entity.js";
import { PaymentTransactionOrmEntity } from "../features/payment/infrastructure/database/payment-transaction.orm-entity.js";
import { PaymentAttemptOrmEntity } from "../features/payment/infrastructure/database/payment-attempt.orm-entity.js";
import { PaymentAuditLogOrmEntity } from "../features/payment/infrastructure/database/payment-audit-log.orm-entity.js";
import { PaymentSecurityAlertOrmEntity } from "../features/payment/infrastructure/database/payment-security-alert.orm-entity.js";
import { PaymentRefundOrmEntity } from "../features/payment/infrastructure/database/payment-refund.orm-entity.js";
import { PaymentWebhookEventOrmEntity } from "../features/payment/infrastructure/database/payment-webhook-event.orm-entity.js";
import { PaymentClientWebhookOrmEntity } from "../features/payment/infrastructure/database/payment-client-webhook.orm-entity.js";
import { WebhookOrmEntity } from "../features/webhook/infrastructure/database/webhook.orm-entity.js";
import { WebhookDeliveryOrmEntity } from "../features/webhook/infrastructure/database/webhook-delivery.orm-entity.js";
import { VideoProjectOrmEntity } from "../features/ai-video/infrastructure/database/video-project.orm-entity.js";
import { VideoSceneOrmEntity } from "../features/ai-video/infrastructure/database/video-scene.orm-entity.js";
import { VideoCharacterOrmEntity } from "../features/ai-video/infrastructure/database/video-character.orm-entity.js";
import { VideoAssetOrmEntity } from "../features/ai-video/infrastructure/database/video-asset.orm-entity.js";
import { ProjectAnalyticsConfigOrmEntity } from "../features/analytics/infrastructure/database/project-analytics-config.orm-entity.js";
import { ProjectVisitorEventOrmEntity } from "../features/analytics/infrastructure/database/project-visitor-event.orm-entity.js";
import { QuotationClientOrmEntity } from "../features/quotation/infrastructure/database/quotation-client.orm-entity.js";
import { QuotationOrmEntity } from "../features/quotation/infrastructure/database/quotation.orm-entity.js";
import { QuotationItemOrmEntity } from "../features/quotation/infrastructure/database/quotation-item.orm-entity.js";
import { QuotationPaymentMilestoneOrmEntity } from "../features/quotation/infrastructure/database/quotation-payment-milestone.orm-entity.js";
import { QuotationStatusHistoryOrmEntity } from "../features/quotation/infrastructure/database/quotation-status-history.orm-entity.js";
import { WebsiteOrmEntity } from "../features/website-cms/infrastructure/database/website.orm-entity.js";
import { WebsitePageOrmEntity } from "../features/website-cms/infrastructure/database/website-page.orm-entity.js";
import { WebsiteSectionOrmEntity } from "../features/website-cms/infrastructure/database/website-section.orm-entity.js";
import { WebsiteLanguageOrmEntity } from "../features/website-cms/infrastructure/database/website-language.orm-entity.js";
import { WebsiteNavigationOrmEntity } from "../features/website-cms/infrastructure/database/website-navigation.orm-entity.js";
import { WebsiteSeoOrmEntity } from "../features/website-cms/infrastructure/database/website-seo.orm-entity.js";
import { WebsiteContentEntryOrmEntity } from "../features/website-cms/infrastructure/database/website-content-entry.orm-entity.js";
import { WebsiteTemplateOrmEntity } from "../features/website-cms/infrastructure/database/website-template.orm-entity.js";
import { WebsiteModuleOrmEntity } from "../features/website-cms/infrastructure/database/website-module.orm-entity.js";
import { WebsiteThemeOrmEntity } from "../features/website-cms/infrastructure/database/website-theme.orm-entity.js";
import { OrganizationBackupOrmEntity, OrganizationBackupScheduleOrmEntity } from "../features/organization/infrastructure/database/organization-backup.orm-entities.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const databaseSsl = envConfig.database.ssl
  ? {
      rejectUnauthorized: true,
      ...(envConfig.database.sslCa ? { ca: envConfig.database.sslCa } : {}),
      ...(envConfig.database.sslCaFile
        ? {
            ca: fs.readFileSync(envConfig.database.sslCaFile, "utf8"),
          }
        : {}),
    }
  : false;

export const AppDataSource = new DataSource({
  type: "postgres",
  host: envConfig.database.host,
  port: envConfig.database.port,
  username: envConfig.database.username,
  password: envConfig.database.password,
  database: envConfig.database.database,
  ssl: databaseSsl,
  synchronize: false,
  logging: process.env.DB_LOGGING === "true",
  extra: {
    // Authentication, payment APIs, and background retry workers share this
    // pool. Three connections is too small for concurrent admin traffic and
    // causes pg-pool acquisition timeouts that surface as auth outages.
    // Keep the default conservative for hosted PostgreSQL plans with a small
    // connection quota. Multiple app/watch processes must not consume all
    // slots and leave none for admin/API traffic.
    max: Number(process.env.DB_POOL_MAX || 5),
    connectionTimeoutMillis: Number(
      process.env.DB_POOL_CONNECTION_TIMEOUT_MS || 30000,
    ),
    idleTimeoutMillis: Number(
      process.env.DB_POOL_IDLE_TIMEOUT_MS || 15000,
    ),
    allowExitOnIdle: true,
  },

  entities: [
    UserOrm,
    RoleOrm,
    PermissionOrm,
    RolePermissionOrm,
    UserPermissionOrm,
    PlanOrmEntity,
    PlanUsageLimitOrmEntity,
    PlanFeatureOrmEntity,
    SubscriptionOrmEntity,
    PaymentOrderOrmEntity,
    PaymentMerchantOrmEntity,
    PaymentApplicationOrmEntity,
    PaymentProviderConfigOrmEntity,
    PaymentOrmEntity,
    PaymentTransactionOrmEntity,
    PaymentAttemptOrmEntity,
    PaymentAuditLogOrmEntity,
    PaymentSecurityAlertOrmEntity,
    PaymentRefundOrmEntity,
    PaymentWebhookEventOrmEntity,
    PaymentClientWebhookOrmEntity,
    OrganizationOrmEntity,
    OrganizationMemberOrmEntity,
    OrganizationInvitationOrm,
    ProjectOrmEntity,
    ProjectMemberOrmEntity,
    AgentOrmEntity,
    AgentToolOrmEntity,
    LeadOrmEntity,
    ConversationOrm,
    MessageOrm,
    ConversationLearningSignalOrm,
    AISettingsOrmEntity,
    AIModelOrmEntity,
    OrganizationModelAccessOrmEntity,
    CompanyProfileOrmEntity,
    WorkspaceSettingsOrmEntity,
    WorkspaceMemberOrmEntity,
    WorkspaceApiKeyOrmEntity,
    PlatformApiKeyOrmEntity,
    PlatformConfigOrmEntity,
    UsageOrm,
    AdminSessionOrm,
    PasswordResetTokenOrm,
    KnowledgeSourceOrmEntity,
    KnowledgeChunkOrmEntity,
    UploadOrmEntity,
    TtsJobOrm,
    WhatsappConnectionOrmEntity,
    PlatformWhatsappConnectionOrmEntity,
    EnquiryNotificationRecipientOrmEntity,
    OrganizationFeatureAccessOrmEntity,
    WebhookOrmEntity,
    WebhookDeliveryOrmEntity,
    VideoProjectOrmEntity,
    VideoSceneOrmEntity,
    VideoCharacterOrmEntity,
    VideoAssetOrmEntity,
    ProjectAnalyticsConfigOrmEntity,
    ProjectVisitorEventOrmEntity,
    QuotationClientOrmEntity,
    QuotationOrmEntity,
    QuotationItemOrmEntity,
    QuotationPaymentMilestoneOrmEntity,
    QuotationStatusHistoryOrmEntity,
    WebsiteOrmEntity,
    WebsitePageOrmEntity,
    WebsiteSectionOrmEntity,
    WebsiteLanguageOrmEntity,
    WebsiteNavigationOrmEntity,
    WebsiteSeoOrmEntity,
    WebsiteContentEntryOrmEntity,
    WebsiteTemplateOrmEntity,
    WebsiteModuleOrmEntity,
    WebsiteThemeOrmEntity,
    OrganizationBackupScheduleOrmEntity,
    OrganizationBackupOrmEntity,
  ],

  // Never load node:test files as TypeORM migrations during server startup.
  migrations: [path.join(__dirname, "migrations/!(*.test).js")],
});

export function getPoolDiagnostics(dataSource = AppDataSource) {
  const pool = dataSource.driver?.master;
  const configuredMax = Number(process.env.DB_POOL_MAX || 10);
  if (!pool) {
    return {
      initialized: false,
      totalCount: 0,
      idleCount: 0,
      waitingCount: 0,
      maxLimit: configuredMax,
    };
  }
  return {
    initialized: Boolean(dataSource.isInitialized),
    totalCount: typeof pool.totalCount === "number" ? pool.totalCount : 0,
    idleCount: typeof pool.idleCount === "number" ? pool.idleCount : 0,
    waitingCount: typeof pool.waitingCount === "number" ? pool.waitingCount : 0,
    maxLimit: configuredMax,
  };
}

export function registerPoolDiagnostics(dataSource = AppDataSource) {
  const pool = dataSource.driver?.master;
  if (pool && !pool._hasDiagnosticsAttached) {
    pool._hasDiagnosticsAttached = true;
    pool.on("error", (err) => {
      console.error("[DatabasePool] Unexpected idle client error:", err?.message || err);
    });
  }
}
