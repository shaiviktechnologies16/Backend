import express from "express";
import fs from "fs";
import helmet from "helmet";
import cors from "cors";
import { configureCorsPolicy } from "./config/cors.config.js";
import { createCsrfOriginMiddleware } from "./common/middleware/csrf-origin.middleware.js";
import { sanitizeRequestBodyMiddleware } from "./common/middleware/sanitize-input.middleware.js";
import path from "path";
import { fileURLToPath } from "url";
import authRoutes, {
  createAuthRoutes,
} from "./features/auth/routes/auth.routes.js";
import { createCaptchaMiddleware } from "./common/middleware/captcha.middleware.js";
import createChatRoutes from "./features/chat/routes/chat.routes.js";
import createProjectRoutes from "./features/project/presentation/routes/project.routes.js";
import createOrganizationRoutes from "./features/organization/presentation/routes/organization.routes.js";
import createOrganizationMemberRoutes from "./features/organization-member/presentation/routes/organization-member.routes.js";
import createAgentRoutes from "./features/agent/presentation/routes/agent.routes.js";
import createProfileRoutes from "./features/profile/presentation/routes/profile.routes.js";
import createAdminRoutes from "./features/admin/presentation/routes/admin.routes.js";
import { createAdminAuthRoutes } from "./features/admin/admin-auth/presentation/routes/admin-auth.routes.js";
import { createAdminTwoFactorRoutes } from "./features/admin/admin-auth/presentation/routes/admin-two-factor.routes.js";
import { AdminTwoFactorService } from "./features/admin/admin-auth/application/services/admin-two-factor.service.js";
import { authenticate } from "./common/middleware/auth.middleware.js";
import createOrganizationInvitationRoutes from "./features/organization-invitations/presentation/routes/organization-invitation.routes.js";
import { requirePlatformRole } from "./features/admin/presentation/middleware/require-platform-role.middleware.js";
import { requirePermission } from "./features/admin/presentation/middleware/require-permission.middleware.js";
import { PlatformRole } from "./features/admin/domain/constants/platform-role.js";
import { createContextTestRoutes } from "./features/shared/context/presentation/routes/context-test.routes.js";
import { createCompanyProfileRoutes } from "./features/workspace/company/presentation/routes/company-profile.routes.js";
import { createWorkspaceSettingsRoutes } from "./features/workspace/settings/presentation/routes/workspace-settings.routes.js";
import { createWorkspaceMemberRoutes } from "./features/workspace/members/presentation/routes/workspace-member.routes.js";
import createPublicChatRoutes from "./features/public-chat/routes/public-chat.routes.js";
import { createWorkspaceDashboardRoutes } from "./features/workspace/dashboard/presentation/routes/workspace-dashboard.routes.js";
import { createWorkspaceModelRoutes } from "./features/workspace/models/presentation/routes/workspace-model.routes.js";
import { createAISettingsRoutes } from "./features/organization/ai-settings/presentation/routes/ai-settings.routes.js";
import { createAIModelRoutes } from "./features/platform/ai-models/presentation/routes/ai-model.routes.js";
import { createOrganizationModelAccessRoutes } from "./features/platform/organization-model-access/presentation/routes/organization-model-access.routes.js";
import createKnowledgeSourceRoutes from "./features/knowledge/presentation/routes/knowledge-source.routes.js";
import createUploadRoutes from "./features/upload/presentation/routes/upload.routes.js";
import createPlatformUploadRoutes from "./features/upload/presentation/routes/platform-upload.routes.js";
import createPlatformStorageRoutes from "./features/upload/presentation/routes/platform-storage.routes.js";
import { PlatformStorageController } from "./features/upload/presentation/controllers/platform-storage.controller.js";
import createAgentToolRoutes from "./features/agent-tool/presentation/routes/agent-tool.routes.js";
import createProjectMemberRoutes from "./features/project-member/presentation/routes/project-member.routes.js";
import { createWorkspaceApiKeyRoutes } from "./features/workspace/api-keys/presentation/routes/workspace-api-key.routes.js";
import { createPlatformApiKeyRoutes } from "./features/platform/api-keys/presentation/routes/platform-api-key.routes.js";
import { createPlatformConfigRoutes } from "./features/platform/config/presentation/routes/platform-config.routes.js";
import createPublicConfigRoutes from "./features/public-config/presentation/routes/public-config.routes.js";
import { PublicConfigController } from "./features/public-config/presentation/controllers/public-config.controller.js";
import { locationCatalogService } from "./features/location/location-catalog.service.js";
import { LocationController } from "./features/location/location.controller.js";
import { createLocationRoutes } from "./features/location/location.routes.js";
import createPlatformBrandingRoutes from "./features/platform/branding/presentation/routes/platform-branding.routes.js";
import createWorkspaceBrandingRoutes from "./features/workspace/branding/presentation/routes/workspace-branding.routes.js";
import createRbacRoutes from "./features/rbac/presentation/routes/rbac.routes.js";
import { RbacController } from "./features/rbac/presentation/controllers/rbac.controller.js";
import createAnalyticsRoutes from "./features/analytics/presentation/routes/analytics.routes.js";
import { createProjectAnalyticsRoutes } from "./features/analytics/presentation/routes/project-analytics.routes.js";
import { createPublicAnalyticsRoutes } from "./features/analytics/presentation/routes/public-analytics.routes.js";
import { createPlanRoutes } from "./features/platform/plans/presentation/routes/plan.routes.js";
import { createPaymentRoutes } from "./features/payment/presentation/routes/payment.routes.js";
import {
  createShaivikPaymentsRoutes,
  createPaymentWebhookRoutes,
  createPlatformPaymentsRoutes,
} from "./features/payment/presentation/routes/shaivik-payments.routes.js";
import {
  createPaymentOrderValidator,
  verifyPaymentValidator,
} from "./features/payment/presentation/validators/payment.validator.js";
import createTTSRoutes from "./features/tts/routes/tts.routes.js";
import createWhatsappConnectionRoutes from "./features/whatsapp/presentation/routes/whatsapp-connection.routes.js";
import createPlatformWhatsappRoutes from "./features/whatsapp/presentation/routes/platform-whatsapp.routes.js";
import { createOrganizationFeatureAccessRoutes } from "./features/platform/organization-feature-access/presentation/routes/organization-feature-access.routes.js";
import { createWorkspaceFeatureAccessRoutes } from "./features/platform/organization-feature-access/presentation/routes/workspace-feature-access.routes.js";
import { createPublicEnquiryRoutes } from "./features/lead/presentation/routes/public-enquiry.routes.js";
import { createPublicProjectRequestRoutes } from "./features/lead/presentation/routes/public-project-request.routes.js";
import { createPublicTTSRoutes } from "./features/tts/routes/public-tts.routes.js";
import { createOrganizationEnquiriesRoutes } from "./features/lead/presentation/routes/organization-enquiries.routes.js";
import createAiVideoRoutes from "./features/ai-video/presentation/routes/ai-video.routes.js";
import { createQuotationRoutes } from "./features/quotation/presentation/routes/quotation.routes.js";
import {
  createWebsiteCmsRoutes,
  createPublicWebsiteRoutes,
  createPublicSiteRoutes,
  createPlatformWebsiteRoutes,
} from "./features/website-cms/presentation/website-cms.routes.js";
import {
  userRepository,
  jwtService,
  organizationModule,
  organizationMemberModule,
  organizationInvitationModule,
  projectMemberModule,
  projectModule,
  agentModule,
  agentToolModule,
  profileModule,
  adminModule,
  adminAuthModule,
  rbacRepository,
  aiModelModule,
  organizationModelAccessModule,
  organizationFeatureAccessModule,
  aiSettingsModule,
  contextModule,
  companyProfileModule,
  workspaceSettingsModule,
  workspaceApiKeysModule,
  workspaceMemberModule,
  platformApiKeysModule,
  platformConfigModule,
  platformBrandingModule,
  workspaceDashboardModule,
  workspaceModelModule,
  publicChatModule,
  knowledgeModule,
  uploadModule,
  workspaceBrandingModule,
  rbacController,
  analyticsModule,
  planModule,
  paymentModule,
  ttsModule,
  whatsappModule,
  leadModule,
  aiVideoModule,
  quotationModule,
  websiteCmsModule,
} from "./container/services.js";
import { errorMiddleware } from "./common/middleware/error.middleware.js";
import { createEntitlementMiddleware } from "./common/middleware/entitlement.middleware.js";
import { AppDataSource, getPoolDiagnostics } from "./database/datasource.js";
import { redisClient } from "./infrastructure/redis/redis.client.js";
import { createPublicRateLimit } from "./common/middleware/public-rate-limit.middleware.js";
import { createEvolutionWebhookAuthMiddleware } from "./features/whatsapp/presentation/middleware/evolution-webhook-auth.middleware.js";
import { createOrganizationRequestScopeMiddleware } from "./common/middleware/organization-request-scope.middleware.js";
import envConfig from "./config/env.config.js";

const app = express();
const publicLeadRateLimit = createPublicRateLimit({
  keyPrefix: "public:lead-submission",
  maxAttempts: 5,
  windowSeconds: 15 * 60,
});
const publicTtsGenerationRateLimit = createPublicRateLimit({
  keyPrefix: "public:tts-generation",
  maxAttempts: 5,
  windowSeconds: 24 * 60 * 60,
  globalMaxAttempts: Number(process.env.TTS_DEMO_GLOBAL_DAILY_LIMIT || 40),
});
const publicAnalyticsRateLimit = createPublicRateLimit({
  keyPrefix: "public:analytics",
  maxAttempts: 120,
  windowSeconds: 60,
});
const publicWebsiteRateLimit = createPublicRateLimit({
  keyPrefix: "public:website",
  maxAttempts: 120,
  windowSeconds: 60,
});
const evolutionWebhookAuthMiddleware = createEvolutionWebhookAuthMiddleware(
  envConfig.evolution.webhookSecret,
);
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
}
app.set("trust proxy", trustProxyHops > 0 ? trustProxyHops : false);

const authMiddleware = authenticate(userRepository, jwtService);
const entitlementMiddleware = createEntitlementMiddleware(
  planModule.entitlementService,
);
const requireOrganizationViewPermission = requirePermission({
  getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
  workspaceMemberPermissionRepository:
    contextModule.workspaceMemberPermissionRepository,
  organizationMemberRepository:
    organizationMemberModule.organizationMemberRepository,
  rbacRepository,
  permission: "organizations.view",
  allowOrganizationOwner: true,
});
const requireOrganizationUpdatePermission = requirePermission({
  getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
  workspaceMemberPermissionRepository:
    contextModule.workspaceMemberPermissionRepository,
  organizationMemberRepository:
    organizationMemberModule.organizationMemberRepository,
  rbacRepository,
  permission: "organizations.update",
  allowOrganizationOwner: true,
});
const requireWhatsappViewPermission = requirePermission({
  getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
  workspaceMemberPermissionRepository:
    contextModule.workspaceMemberPermissionRepository,
  organizationMemberRepository:
    organizationMemberModule.organizationMemberRepository,
  rbacRepository,
  permission: "whatsapp.view",
  allowOrganizationOwner: true,
});
const requireOrganizationFeaturePlatformRole = requirePlatformRole(
  adminModule.requirePlatformRoleUseCase,
  [PlatformRole.PLATFORM_ADMIN, PlatformRole.PLATFORM_MANAGER],
);
const requireTtsManagePermission = requirePermission({
  getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
  workspaceMemberPermissionRepository:
    contextModule.workspaceMemberPermissionRepository,
  organizationMemberRepository:
    organizationMemberModule.organizationMemberRepository,
  rbacRepository,
  permission: "tts.manage",
});

const corsMiddleware = configureCorsPolicy();
app.use(corsMiddleware);
app.use(createCsrfOriginMiddleware());
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: false,
  }),
);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const publicUploadsStatic = express.static(path.join(__dirname, "../uploads"));
app.use(
  "/uploads",
  (req, res, next) => {
    let requestPath;
    try {
      requestPath = req.path || "";
      // Decode repeatedly so encoded separators and traversal cannot bypass the
      // private directory check before express.static normalizes the path.
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const decodedPath = decodeURIComponent(requestPath);
        if (decodedPath === requestPath) break;
        requestPath = decodedPath;
      }
      if (/%[0-9a-f]{2}/i.test(requestPath)) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid upload path." });
      }
    } catch {
      return res
        .status(400)
        .json({ success: false, message: "Invalid upload path." });
    }

    const normalizedPath = path.posix.normalize(
      `/${requestPath.replace(/\\/g, "/")}`,
    );
    const pathSegments = normalizedPath.split("/").filter(Boolean);
    const isPrivateUploadPath = pathSegments.some((segment) =>
      ["INVOICES", "KNOWLEDGE_FILE"].includes(segment.toUpperCase()),
    );
    if (isPrivateUploadPath) {
      return res.status(404).json({
        success: false,
        message: "The requested file was not found.",
      });
    }

    return next();
  },
  publicUploadsStatic,
);

// Preserve the exact bytes Razorpay signs. Parsing or sanitizing this payload
// before signature verification invalidates its HMAC.
app.use(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
);
app.use(
  "/api/v1/payment-webhooks",
  express.raw({ type: "application/json", limit: "1mb" }),
);

// Global body parser with strict 100kb limit for general application security.
// Routes handling large payloads (such as TTS routes for reference audio) use route-specific parsers.
app.use((req, res, next) => {
  const url = req.originalUrl || req.url || req.path || "";
  if (
    url.startsWith("/api/v1/payments/webhook") ||
    url.startsWith("/api/v1/payment-webhooks") ||
    url.startsWith("/api/v1/tts") ||
    url.startsWith("/api/v1/public/tts") ||
    url.startsWith("/api/public/tts") ||
    url.startsWith("/api/tts")
  ) {
    return next();
  }
  return express.json()(req, res, next);
});
app.use((req, res, next) => {
  const reqUrl = req.originalUrl || req.url || "";
  if (
    reqUrl.startsWith("/api/v1/payments/webhook") ||
    reqUrl.startsWith("/api/v1/payment-webhooks")
  ) {
    return next();
  }
  return sanitizeRequestBodyMiddleware(req, res, next);
});

// Provider-independent payment webhook endpoints (raw body preserved for HMAC)
app.use(
  "/api/v1/payment-webhooks",
  createPaymentWebhookRoutes({
    controller: paymentModule.shaivikPaymentsController,
  }),
);

// Unified Shaivik Payments API (mounted before legacy workspace routes so public
// checkout/status endpoints and API-key endpoints are not blocked by workspace auth)
app.use(
  "/api/v1/payments",
  createShaivikPaymentsRoutes({
    controller: paymentModule.shaivikPaymentsController,
    apiAuthMiddleware: paymentModule.paymentApiAuthMiddleware,
  }),
);

app.use(
  "/api/v1/payments",
  createPaymentRoutes({
    paymentController: paymentModule.paymentController,
    middleware: contextModule.middlewares.workspaceContextMiddleware,
  }),
);

const adminTwoFactorService = new AdminTwoFactorService({
  dataSource: AppDataSource,
  encryptionService: paymentModule.paymentEncryptionService,
});
adminAuthModule.adminLoginUseCase.adminTwoFactorService = adminTwoFactorService;

// Platform Admin — Shaivik Payments Management
app.use(
  "/api/v1/platform/payments",
  createPlatformPaymentsRoutes({
    controller: paymentModule.shaivikPaymentsController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
      ]),
    ],
    twoFactorService: adminTwoFactorService,
  }),
);

// Razorpay Standard Web Checkout Endpoints
app.post(
  "/api/create-order",
  ...contextModule.middlewares.workspaceContextMiddleware,
  createPaymentOrderValidator,
  paymentModule.paymentController.createOrder,
);

app.post(
  "/api/verify-payment",
  ...contextModule.middlewares.workspaceContextMiddleware,
  verifyPaymentValidator,
  paymentModule.paymentController.verifyPayment,
);

app.get(["/analytics.js", "/public/analytics.js"], (req, res) => {
  const filePath = path.resolve(__dirname, "../../Admin/public/analytics.js");
  if (fs.existsSync(filePath)) {
    res.setHeader("Content-Type", "application/javascript");
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.sendFile(filePath);
  }
  res.status(404).send("// analytics.js not found");
});

app.get("/health", async (req, res) => {
  const pool = getPoolDiagnostics();
  const redisConnected = Boolean(redisClient?.isOpen);
  let databaseConnected = false;
  try {
    await AppDataSource.query("SELECT 1");
    databaseConnected = true;
  } catch {
    databaseConnected = false;
  }
  const redisRequired = process.env.NODE_ENV === "production";
  const healthy =
    pool.initialized && databaseConnected && (!redisRequired || redisConnected);
  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    status: healthy ? "healthy" : "unavailable",
    database: {
      status: databaseConnected ? "connected" : "disconnected",
      pool: {
        total: pool.totalCount,
        idle: pool.idleCount,
        waiting: pool.waitingCount,
        max: pool.maxLimit,
      },
    },
    redis: { status: redisConnected ? "connected" : "disconnected" },
  });
});

if (process.env.NODE_ENV !== "production") {
  app.get("/api/test/company-services", (req, res) => {
    res.json({
      success: true,
      data: {
        services: [
          "Mobile App Development",
          "Website Development",
          "UI/UX Design",
          "AI Solutions",
          "Cloud Services",
          "Digital Marketing",
        ],
      },
    });
  });
}

app.use(
  "/api/v1/public/config",
  createPublicConfigRoutes({
    publicConfigController: new PublicConfigController({
      getPlatformConfigUseCase: platformConfigModule.getPlatformConfigUseCase,
    }),
  }),
);

app.use(
  "/api/v1/locations",
  createLocationRoutes(new LocationController(locationCatalogService)),
);

app.use(
  "/api/v1/public/enquiries",
  createPublicEnquiryRoutes({
    publicEnquiryController: leadModule.publicEnquiryController,
    rateLimit: publicLeadRateLimit,
  }),
);

app.use(
  "/api/v1/public/project-requests",
  createPublicProjectRequestRoutes({
    publicProjectRequestController: leadModule.publicProjectRequestController,
    rateLimit: publicLeadRateLimit,
  }),
);

app.use(
  ["/api/v1/public/tts", "/api/public/tts", "/api/tts"],
  createPublicTTSRoutes({
    publicTtsController: ttsModule.publicTtsController,
    generationRateLimit: publicTtsGenerationRateLimit,
  }),
);

app.use(
  "/api/v1/platform/branding",
  createPlatformBrandingRoutes({
    controller: platformBrandingModule.platformBrandingController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/platform/plans",
  createPlanRoutes({
    planController: planModule.planController,
    organizationMiddleware:
      contextModule.middlewares.workspaceContextMiddleware,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/platform/quotations",
  createQuotationRoutes({
    quotationController: quotationModule.quotationController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/workspace/branding",
  createWorkspaceBrandingRoutes({
    controller: workspaceBrandingModule.workspaceBrandingController,
    authMiddleware,
    workspaceContextMiddleware:
      contextModule.middlewares.workspaceContextMiddleware,
  }),
);

app.use(
  "/api/v1/platform/ai-models",
  createAIModelRoutes({
    aiModelController: aiModelModule.aiModelController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/platform/organization-model-access",
  createOrganizationModelAccessRoutes({
    organizationModelAccessController:
      organizationModelAccessModule.organizationModelAccessController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/platform/organization-feature-access",
  createOrganizationFeatureAccessRoutes({
    organizationFeatureAccessController:
      organizationFeatureAccessModule.organizationFeatureAccessController,
    readMiddleware: [authMiddleware, requireOrganizationFeaturePlatformRole],
    updateMiddleware: [
      authMiddleware,
      requireOrganizationFeaturePlatformRole,
      requireOrganizationUpdatePermission,
    ],
  }),
);

app.get(
  "/api/v1/platform/organizations/:organizationId/data-export",
  authMiddleware,
  requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
    PlatformRole.PLATFORM_ADMIN,
  ]),
  workspaceSettingsModule.workspaceSettingsController
    .exportPlatformOrganizationData,
);

app.get(
  "/api/v1/platform/organizations/:organizationId/backups",
  authMiddleware,
  requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
    PlatformRole.PLATFORM_ADMIN,
  ]),
  workspaceSettingsModule.workspaceSettingsController
    .platformGetBackupManagement,
);
app.put(
  "/api/v1/platform/organizations/:organizationId/backups/schedule",
  authMiddleware,
  requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
    PlatformRole.PLATFORM_ADMIN,
  ]),
  workspaceSettingsModule.workspaceSettingsController
    .platformUpdateBackupSchedule,
);
app.get(
  "/api/v1/platform/organizations/:organizationId/backups/:backupId/download",
  authMiddleware,
  requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
    PlatformRole.PLATFORM_ADMIN,
  ]),
  workspaceSettingsModule.workspaceSettingsController.downloadStoredBackup,
);

app.use(
  "/api/v1/workspace/feature-access",
  createWorkspaceFeatureAccessRoutes({
    workspaceFeatureAccessController:
      organizationFeatureAccessModule.workspaceFeatureAccessController,
    authMiddleware,
    organizationContextMiddleware:
      contextModule.middlewares.organizationContextMiddleware,
  }),
);

app.use(
  "/api/v1/platform/api-keys",
  createPlatformApiKeyRoutes({
    platformApiKeyController: platformApiKeysModule.platformApiKeyController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/platform/config",
  createPlatformConfigRoutes({
    platformConfigController: platformConfigModule.platformConfigController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/platform/uploads",
  createPlatformUploadRoutes({
    uploadController: uploadModule.uploadController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/platform/storage",
  createPlatformStorageRoutes({
    controller: new PlatformStorageController({
      uploadRepository: uploadModule.uploadRepository,
      storageProvider: uploadModule.storageProvider,
      localStorageProvider: uploadModule.localStorageProvider,
      uploadFileUseCase: uploadModule.uploadFileUseCase,
      organizationRepository: organizationModule.organizationRepository,
    }),
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/tts",
  createTTSRoutes({
    controller: ttsModule.controller,
    jobController: ttsModule.jobController,
    middleware: [authMiddleware, requireTtsManagePermission],
  }),
);

if (process.env.NODE_ENV !== "production") {
  app.use(
    "/api/v1/context-test",
    createContextTestRoutes({
      middlewares: contextModule.middlewares,
    }),
  );
}

app.use(
  "/api/v1/workspace/company",
  createCompanyProfileRoutes({
    companyProfileController: companyProfileModule.companyProfileController,
    middleware: companyProfileModule.contextMiddleware,
  }),
);

app.use(
  "/api/v1/workspace/websites",
  createWebsiteCmsRoutes({
    controller: websiteCmsModule.controller,
    workspaceMiddleware: contextModule.middlewares.workspaceContextMiddleware,
    permissions: {
      getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
      workspaceMemberPermissionRepository:
        contextModule.workspaceMemberPermissionRepository,
      organizationMemberRepository:
        organizationMemberModule.organizationMemberRepository,
      rbacRepository,
    },
  }),
);

app.use(
  "/api/v1/public/websites",
  publicWebsiteRateLimit,
  createPublicWebsiteRoutes({ controller: websiteCmsModule.controller }),
);

app.use(
  "/api/v1/public/sites",
  publicWebsiteRateLimit,
  createPublicSiteRoutes({ controller: websiteCmsModule.controller }),
);

app.use(
  "/api/v1/platform/websites",
  createPlatformWebsiteRoutes({
    controller: websiteCmsModule.controller,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/workspace/settings",
  createWorkspaceSettingsRoutes({
    workspaceSettingsController:
      workspaceSettingsModule.workspaceSettingsController,
    middleware: workspaceSettingsModule.contextMiddleware,
  }),
);

app.use(
  "/api/v1/workspace/api-keys",
  createWorkspaceApiKeyRoutes({
    workspaceApiKeyController: workspaceApiKeysModule.workspaceApiKeyController,
    middleware: contextModule.middlewares.workspaceContextMiddleware,
  }),
);
app.use(
  "/api/v1/workspace/models",
  createWorkspaceModelRoutes({
    workspaceModelController: workspaceModelModule.workspaceModelController,
    middleware: workspaceModelModule.contextMiddleware,
  }),
);

const captchaMiddleware = createCaptchaMiddleware({
  getPlatformConfigUseCase: platformConfigModule.getPlatformConfigUseCase,
});

const configuredAuthRoutes = createAuthRoutes({
  captchaMiddleware,
  getPlatformConfigUseCase: platformConfigModule.getPlatformConfigUseCase,
});
app.use("/api/auth", configuredAuthRoutes);
app.use("/api/v1/auth", configuredAuthRoutes);

app.use(
  "/api/v1/admin/auth",
  createAdminAuthRoutes({
    adminAuthController: adminAuthModule.adminAuthController,
    requirePlatformRoleUseCase: adminModule.requirePlatformRoleUseCase,
    userRepository,
    jwtService,
    captchaMiddleware,
  }),
);

if (paymentModule.shaivikPaymentsService) {
  paymentModule.shaivikPaymentsService.twoFactorLoginChallengeEnabled = true;
  paymentModule.shaivikPaymentsService.csrfProtectionEnabled = true;
  paymentModule.shaivikPaymentsService.securityHeadersEnabled = true;
  paymentModule.shaivikPaymentsService.rateLimitingEnabled = true;
}

app.use(
  "/api/v1/admin/auth/2fa",
  createAdminTwoFactorRoutes({
    twoFactorService: adminTwoFactorService,
    authMiddleware,
    adminAuthController: adminAuthModule.adminAuthController,
  }),
);

app.use(
  "/api/v1/admin",
  authMiddleware,
  requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
    PlatformRole.PLATFORM_ADMIN,
    PlatformRole.PLATFORM_MANAGER,
  ]),
  createAdminRoutes(
    adminModule.adminController,
    adminModule.userRepository,
    adminModule.getUserPermissionsUseCase,
    jwtService,
    contextModule.workspaceMemberPermissionRepository,
    organizationMemberModule.organizationMemberRepository,
    rbacRepository,
  ),
);

app.use(
  "/api/v1/profile",
  createProfileRoutes({
    profileController: profileModule.profileController,
    authMiddleware,
  }),
);

app.use(
  "/api/chat",
  createChatRoutes({
    middleware: authMiddleware,
    checkProjectAccessUseCase: projectMemberModule.checkProjectAccessUseCase,
    getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
    workspaceMemberPermissionRepository:
      contextModule.workspaceMemberPermissionRepository,
    organizationMemberRepository:
      organizationMemberModule.organizationMemberRepository,
    rbacRepository,
  }),
);

app.use(
  "/api/v1/projects",
  createProjectRoutes(
    projectModule.projectController,
    contextModule.middlewares.workspaceContextMiddleware,
    adminModule.getUserPermissionsUseCase,
    contextModule.workspaceMemberPermissionRepository,
    organizationMemberModule.organizationMemberRepository,
    rbacRepository,
    entitlementMiddleware,
  ),
);

app.use(
  "/api/v1/project-members",
  createProjectMemberRoutes(projectMemberModule.projectMemberController, authMiddleware, {
    getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
    workspaceMemberPermissionRepository:
      contextModule.workspaceMemberPermissionRepository,
    organizationMemberRepository:
      organizationMemberModule.organizationMemberRepository,
    rbacRepository,
  }),
);

app.use(
  "/api/v1/agent-tools",
  createAgentToolRoutes(agentToolModule.agentToolController, authMiddleware),
);

app.use(
  "/api/v1/agents",
  createAgentRoutes(
    agentModule.agentController,
    authMiddleware,
    contextModule.middlewares.workspaceContextMiddleware,
    adminModule.getUserPermissionsUseCase,
    contextModule.workspaceMemberPermissionRepository,
    organizationMemberModule.organizationMemberRepository,
    rbacRepository,
    entitlementMiddleware,
  ),
);

app.use(
  "/api/v1/whatsapp-connections",
  createWhatsappConnectionRoutes(
    whatsappModule.whatsappConnectionController,
    authMiddleware,
    contextModule.middlewares.workspaceContextMiddleware,
    adminModule.getUserPermissionsUseCase,
    contextModule.workspaceMemberPermissionRepository,
    organizationMemberModule.organizationMemberRepository,
    rbacRepository,
    organizationFeatureAccessModule.organizationFeatureAccessRepository,
    entitlementMiddleware,
    evolutionWebhookAuthMiddleware,
  ),
);

app.use(
  "/api/v1/platform/whatsapp",
  createPlatformWhatsappRoutes({
    controller: whatsappModule.platformWhatsappController,
    middleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/projects/:projectId/knowledge",
  createKnowledgeSourceRoutes(
    knowledgeModule.knowledgeSourceController,
    authMiddleware,
    contextModule.middlewares.workspaceContextMiddleware,
    adminModule.getUserPermissionsUseCase,
    contextModule.workspaceMemberPermissionRepository,
    organizationMemberModule.organizationMemberRepository,
    rbacRepository,
    entitlementMiddleware,
  ),
);

app.use(
  "/api/v1/projects/:projectId/uploads",
  createUploadRoutes({
    uploadController: uploadModule.uploadController,
    workspaceContextMiddleware:
      contextModule.middlewares.workspaceContextMiddleware,
    getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
    workspaceMemberPermissionRepository:
      contextModule.workspaceMemberPermissionRepository,
    organizationMemberRepository:
      organizationMemberModule.organizationMemberRepository,
    rbacRepository,
  }),
);

app.use(
  "/api/v1/organizations",
  createOrganizationRoutes(organizationModule.organizationController, {
    platformManageMiddleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
        PlatformRole.PLATFORM_MANAGER,
      ]),
    ],
    logoManageMiddleware: [
      authMiddleware,
      async (req, res, next) => {
        const userId = req.user?.id;
        const organizationId = req.params.organizationId;

        if (!userId || !organizationId) {
          return res.status(401).json({
            success: false,
            error: {
              code: "UNAUTHORIZED",
              message: "Authentication required.",
            },
          });
        }

        try {
          await adminModule.requirePlatformRoleUseCase.execute(userId, [
            PlatformRole.PLATFORM_ADMIN,
            PlatformRole.PLATFORM_MANAGER,
          ]);
          return next();
        } catch {
          // Not a platform admin/manager — check active OWNER/ADMIN membership
        }

        try {
          const isUuid =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              organizationId,
            );
          if (!isUuid) {
            return res.status(400).json({
              success: false,
              error: {
                code: "INVALID_ORGANIZATION_ID",
                message: "Invalid organization ID.",
              },
            });
          }

          const member =
            await organizationMemberModule.organizationMemberRepository.findByOrganizationAndUser(
              organizationId,
              userId,
            );

          if (
            member &&
            member.status === "ACTIVE" &&
            ["OWNER", "ADMIN"].includes(member.role)
          ) {
            return next();
          }

          return res.status(403).json({
            success: false,
            error: {
              code: "ORGANIZATION_LOGO_UPDATE_FORBIDDEN",
              message:
                "Only platform admins or organization owners/admins can update the organization logo.",
            },
          });
        } catch (err) {
          return next(err);
        }
      },
    ],
    platformAdminMiddleware: [
      authMiddleware,
      requirePlatformRole(adminModule.requirePlatformRoleUseCase, [
        PlatformRole.PLATFORM_ADMIN,
      ]),
    ],
  }),
);

app.use(
  "/api/v1/organizations",
  createOrganizationEnquiriesRoutes({
    getOrganizationEnquiriesController:
      leadModule.getOrganizationEnquiriesController,
    updateLeadStatusController: leadModule.updateLeadStatusController,
    readMiddleware: [
      authMiddleware,
      ...createOrganizationRequestScopeMiddleware(
        contextModule.middlewares.organizationContextMiddleware,
      ),
      requireOrganizationViewPermission,
    ],
    updateMiddleware: [
      authMiddleware,
      ...createOrganizationRequestScopeMiddleware(
        contextModule.middlewares.organizationContextMiddleware,
      ),
      requireOrganizationUpdatePermission,
    ],
  }),
);

app.use(
  "/api/v1/organization-invitations",
  createOrganizationInvitationRoutes(
    organizationInvitationModule.organizationInvitationController,
    authMiddleware,
    entitlementMiddleware,
    contextModule.middlewares.organizationContextMiddleware,
    requireOrganizationViewPermission,
    requireOrganizationUpdatePermission,
  ),
);

app.use(
  "/api/v1/organization-members",
  createOrganizationMemberRoutes(
    organizationMemberModule.organizationMemberController,
    authMiddleware,
    entitlementMiddleware,
    contextModule.middlewares.organizationContextMiddleware,
    requireOrganizationViewPermission,
    requireOrganizationUpdatePermission,
    requireWhatsappViewPermission,
  ),
);

app.use(
  "/api/v1/organizations",
  createAISettingsRoutes({
    aiSettingsController: aiSettingsModule.aiSettingsController,
    authMiddleware,
    organizationContextMiddleware:
      contextModule.middlewares.organizationContextMiddleware,
    viewPermissionMiddleware: requireOrganizationViewPermission,
    updatePermissionMiddleware: requireOrganizationUpdatePermission,
  }),
);

app.use(
  "/api/v1/workspace/members",
  createWorkspaceMemberRoutes({
    workspaceMemberController: workspaceMemberModule.workspaceMemberController,
    middleware: workspaceMemberModule.contextMiddleware,
    entitlementMiddleware,
  }),
);

app.use(
  "/api/v1/workspace/dashboard",
  createWorkspaceDashboardRoutes({
    workspaceDashboardController:
      workspaceDashboardModule.workspaceDashboardController,
    middleware: workspaceDashboardModule.contextMiddleware,
  }),
);

app.use(
  "/api/public/chat",
  createPublicChatRoutes({
    controller: publicChatModule.publicChatController,
  }),
);
app.use(
  "/api/public/analytics",
  createPublicAnalyticsRoutes({
    publicAnalyticsController: analyticsModule.publicAnalyticsController,
    rateLimit: publicAnalyticsRateLimit,
  }),
);

app.use(
  "/api/v1/projects/:projectId/analytics",
  createProjectAnalyticsRoutes({
    projectAnalyticsController: analyticsModule.projectAnalyticsController,
    authMiddleware,
    workspaceContextMiddleware:
      contextModule.middlewares.workspaceContextMiddleware,
    checkProjectAccessUseCase: projectMemberModule.checkProjectAccessUseCase,
    getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
    workspaceMemberPermissionRepository:
      contextModule.workspaceMemberPermissionRepository,
    organizationMemberRepository:
      organizationMemberModule.organizationMemberRepository,
    rbacRepository,
  }),
);

app.use(
  "/api/v1/analytics",
  createAnalyticsRoutes({
    analyticsController: analyticsModule.analyticsController,
    authMiddleware,
    getUserPermissionsUseCase: adminModule.getUserPermissionsUseCase,
    workspaceMemberPermissionRepository:
      contextModule.workspaceMemberPermissionRepository,
    organizationMemberRepository:
      organizationMemberModule.organizationMemberRepository,
    rbacRepository,
  }),
);

app.use(
  "/api/v1/ai-video",
  createAiVideoRoutes({
    videoProjectController: aiVideoModule.videoProjectController,
    videoCharacterController: aiVideoModule.videoCharacterController,
    videoSceneController: aiVideoModule.videoSceneController,
    aiDirectorController: aiVideoModule.aiDirectorController,
    authMiddleware,
    workspaceContextMiddleware:
      contextModule.middlewares.workspaceContextMiddleware,
    viewPermissionMiddleware: requireOrganizationViewPermission,
    updatePermissionMiddleware: requireOrganizationUpdatePermission,
  }),
);

app.use("/api/v1/rbac", createRbacRoutes(rbacController, authMiddleware));
app.use(errorMiddleware);
export default app;
