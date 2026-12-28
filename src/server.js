import "dotenv/config";

import app from "./app.js";
import { appConfig } from "./config/index.js";
import { AppDataSource, registerPoolDiagnostics } from "./database/datasource.js";
import { connectRedis, redisClient } from "./infrastructure/redis/redis.client.js";
import {
  dailyClosureScheduler,
  organizationBackupScheduler,
  paymentWebhookRetryScheduler,
} from "./container/services.js";
import {
  initializeWorkspaceRealtimePubSub,
  shutdownWorkspaceRealtimePubSub,
} from "./common/utils/workspace-event-emitter.js";
import { validatePaymentEnvironment } from "./features/payment/infrastructure/services/payment-env-validator.js";

const { port } = appConfig;

let isShuttingDown = false;

function validateProductionEnvironment() {
  if (process.env.NODE_ENV !== "production") return;

  const looksLikePlaceholder = (value) =>
    /change.?me|replace.?me|placeholder|example|password123|^postgres$/i.test(
      String(value || "").trim(),
    );

  const requiredValues = [
    ["DB_HOST", process.env.DB_HOST],
    ["DB_USERNAME", process.env.DB_USERNAME],
    ["DB_DATABASE", process.env.DB_DATABASE],
  ];
  const missing = requiredValues
    .filter(([, value]) => !String(value || "").trim())
    .map(([name]) => name);

  const databasePassword = String(process.env.DB_PASSWORD || "").trim();
  if (databasePassword.length < 16 || looksLikePlaceholder(databasePassword)) {
    missing.push("DB_PASSWORD (must be a non-placeholder value of at least 16 characters)");
  }

  const jwtSecret = String(process.env.JWT_SECRET || "").trim();
  if (
    jwtSecret.length < 32 ||
    /^(.)\1+$/.test(jwtSecret) ||
    /secret.?key/i.test(jwtSecret) ||
    looksLikePlaceholder(jwtSecret)
  ) {
    missing.push("JWT_SECRET (must be at least 32 characters)");
  }

  const webhookSecret = String(
    process.env.RAZORPAY_WEBHOOK_SECRET || "",
  ).trim();
  if (webhookSecret.length < 32 || looksLikePlaceholder(webhookSecret)) {
    missing.push("RAZORPAY_WEBHOOK_SECRET (must be at least 32 characters)");
  }

  const paymentEnv = validatePaymentEnvironment(process.env);
  if (!paymentEnv.ok) {
    missing.push(...paymentEnv.errors);
  }

  const evolutionWebhookSecret = String(
    process.env.EVOLUTION_WEBHOOK_SECRET || "",
  ).trim();
  if (
    evolutionWebhookSecret.length < 32 ||
    looksLikePlaceholder(evolutionWebhookSecret)
  ) {
    missing.push(
      "EVOLUTION_WEBHOOK_SECRET (must be at least 32 characters)",
    );
  }

  const agentToolEncryptionKey = String(
    process.env.AGENT_TOOL_ENCRYPTION_KEY || "",
  ).trim();
  if (!/^[a-f\d]{64}$/i.test(agentToolEncryptionKey)) {
    missing.push(
      "AGENT_TOOL_ENCRYPTION_KEY (must be a 32-byte hexadecimal key)",
    );
  }

  const apiKeyEncryptionSecret = String(
    process.env.API_KEY_ENCRYPTION_SECRET || "",
  ).trim();
  if (
    apiKeyEncryptionSecret.length < 32 ||
    looksLikePlaceholder(apiKeyEncryptionSecret)
  ) {
    missing.push(
      "API_KEY_ENCRYPTION_SECRET (must be a non-placeholder value of at least 32 characters)",
    );
  }

  const adminSetupToken = String(
    process.env.ADMIN_SETUP_TOKEN || "",
  ).trim();
  if (adminSetupToken.length < 32 || looksLikePlaceholder(adminSetupToken)) {
    missing.push("ADMIN_SETUP_TOKEN (must be a non-placeholder value of at least 32 characters)");
  }

  const evolutionApiKey = String(process.env.EVOLUTION_API_KEY || "").trim();
  if (!evolutionApiKey || looksLikePlaceholder(evolutionApiKey)) {
    missing.push("EVOLUTION_API_KEY (must be configured for WhatsApp integration)");
  }

  const evolutionApiUrl = String(process.env.EVOLUTION_API_URL || "").trim();
  try {
    const parsedEvolutionApiUrl = new URL(evolutionApiUrl);
    if (parsedEvolutionApiUrl.protocol !== "https:") {
      missing.push("EVOLUTION_API_URL (must use HTTPS in production)");
    }
  } catch {
    missing.push("EVOLUTION_API_URL (must be an explicit, valid URL in production)");
  }

  const evolutionWebhookUrl = String(
    process.env.EVOLUTION_WEBHOOK_URL || "",
  ).trim();
  try {
    const parsedEvolutionWebhookUrl = new URL(evolutionWebhookUrl);
    if (parsedEvolutionWebhookUrl.protocol !== "https:") {
      missing.push("EVOLUTION_WEBHOOK_URL (must use HTTPS)");
    }
  } catch {
    missing.push("EVOLUTION_WEBHOOK_URL (must be an explicit public HTTPS URL)");
  }

  const redisUrl = String(process.env.REDIS_URL || "").trim();
  const redisHost = String(process.env.REDIS_HOST || "").trim();
  let parsedRedisUrl = null;
  if (!redisUrl && !redisHost) {
    missing.push("REDIS_URL or REDIS_HOST");
  }
  if (redisUrl) {
    try {
      parsedRedisUrl = new URL(redisUrl);
      if (!["redis:", "rediss:"].includes(parsedRedisUrl.protocol)) {
        missing.push("REDIS_URL (must use redis:// or rediss://)");
      }
    } catch {
      missing.push("REDIS_URL (must be a valid Redis URL)");
    }
  }
  let redisPassword = String(process.env.REDIS_PASSWORD || "").trim();
  if (!redisPassword && parsedRedisUrl) {
    try {
      redisPassword = decodeURIComponent(parsedRedisUrl.password || "");
    } catch {
      missing.push("REDIS_URL (contains invalid password encoding)");
    }
  }
  if (
    redisUrl ||
    redisHost ||
    process.env.NODE_ENV === "production"
  ) {
    if (redisPassword.length < 24 || looksLikePlaceholder(redisPassword)) {
      missing.push("REDIS_PASSWORD (must be a non-placeholder value of at least 24 characters)");
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Production configuration is incomplete: ${missing.join(", ")}`,
    );
  }
}

async function bootstrap() {
  try {
    validateProductionEnvironment();
    await AppDataSource.initialize();
    registerPoolDiagnostics(AppDataSource);

    if (process.env.RUN_MIGRATIONS !== "false") {
      await AppDataSource.runMigrations();
    } else {
      console.log(
        "ℹ️ Skipping migrations synchronization (RUN_MIGRATIONS=false)",
      );
    }

    try {
      const client = await connectRedis();
      if (process.env.NODE_ENV === "production" && !client?.isReady) {
        throw new Error("Redis is required and must be reachable in production.");
      }
      if (client?.isReady) {
        // Realtime is an enhancement, not a prerequisite for serving HTTP.
        // A stalled Redis subscriber must not prevent app.listen() from
        // running: otherwise login/dashboard requests fail even though the
        // database and the main Redis connection are healthy.
        const realtimeSetup = initializeWorkspaceRealtimePubSub(client).catch(
          (realtimeError) => {
            console.warn(
              "⚠️ Redis realtime startup warning:",
              realtimeError?.message || realtimeError,
            );
            return false;
          },
        );
        const realtimeTimeout = new Promise((resolve) => {
          const timer = setTimeout(() => resolve(false), 3000);
          timer.unref?.();
        });
        const realtimeReady = await Promise.race([
          realtimeSetup,
          realtimeTimeout,
        ]);
        if (!realtimeReady) {
          console.warn(
            "⚠️ Redis realtime is unavailable; continuing without realtime pub/sub.",
          );
        }
      }
    } catch (redisErr) {
      if (process.env.NODE_ENV === "production") throw redisErr;
      console.warn("⚠️ Redis startup warning:", redisErr?.message || redisErr);
      console.warn("ℹ️ Server running with local concurrency fallback.");
    }

    const server = app.listen(port, "0.0.0.0", () => {
      if (process.env.ENABLE_DAILY_CLOSURE_SCHEDULER !== "false") {
        try {
          dailyClosureScheduler.start();
        } catch (schedErr) {
          console.warn("⚠️ Failed to start daily closure scheduler:", schedErr?.message || schedErr);
        }
      }
      if (process.env.ENABLE_ORGANIZATION_BACKUP_SCHEDULER !== "false") {
        try {
          organizationBackupScheduler.start();
        } catch (schedErr) {
          console.warn("⚠️ Failed to start organization backup scheduler:", schedErr?.message || schedErr);
        }
      }
      if (process.env.ENABLE_PAYMENT_WEBHOOK_RETRY_SCHEDULER !== "false") {
        try {
          paymentWebhookRetryScheduler.start();
        } catch (schedErr) {
          console.warn("⚠️ Failed to start payment webhook retry scheduler:", schedErr?.message || schedErr);
        }
      }
    });

    const gracefulShutdown = async (signal) => {
      if (isShuttingDown) return;
      isShuttingDown = true;
      console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

      server.close(async () => {
        console.log("🔒 HTTP server closed.");
        try {
          if (dailyClosureScheduler?.stop) {
            dailyClosureScheduler.stop();
          }
          organizationBackupScheduler?.stop?.();
          paymentWebhookRetryScheduler?.stop?.();
          await shutdownWorkspaceRealtimePubSub();
          if (redisClient?.isOpen) {
            await redisClient.quit();
          }
          if (AppDataSource.isInitialized) {
            await AppDataSource.destroy();
            console.log("🔌 PostgreSQL DataSource destroyed cleanly.");
          }
        } catch (err) {
          console.error("⚠️ Error during database disconnect:", err?.message || err);
        }
        process.exit(0);
      });

      setTimeout(() => {
        console.error("⚠️ Forcing shutdown after timeout.");
        process.exit(1);
      }, 10000).unref();
    };

    process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  } catch (error) {
    console.error("❌ Failed to start application");
    console.error(error);
    process.exit(1);
  }
}

bootstrap();
