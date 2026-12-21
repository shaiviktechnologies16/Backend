import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { AppDataSource } from "../src/database/datasource.js";
import { PaymentEncryptionService } from "../src/features/payment/infrastructure/services/payment-encryption.service.js";

const PAYMENT_TABLES = [
  "roles",
  "users",
  "payment_merchants",
  "payment_applications",
  "payment_provider_configs",
  "payments",
  "payment_attempts",
  "payment_transactions",
  "payment_refunds",
  "payment_webhook_events",
  "payment_client_webhooks",
  "payment_audit_logs",
  "payment_security_alerts",
  "admin_two_factor_auth",
  "payment_backup_audits",
];

function encryptBuffer(buffer, secret) {
  const key = crypto.createHash("sha256").update(String(secret)).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

function decryptBuffer(buffer, secret) {
  const key = crypto.createHash("sha256").update(String(secret)).digest();
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const encrypted = buffer.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

function applyRetention(backupDir, maxFiles = 14) {
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith("shaivik-payments-") && f.endsWith(".sql.enc"))
    .map((f) => ({ name: f, mtime: fs.statSync(path.join(backupDir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);

  // Never delete the most recent successful backup
  const toDelete = files.slice(Math.max(1, maxFiles));
  for (const item of toDelete) {
    fs.unlinkSync(path.join(backupDir, item.name));
  }
}

async function main() {
  const verifyRestore = process.argv.includes("--verify-restore");
  const encryptionSecret =
    process.env.API_KEY_ENCRYPTION_SECRET || process.env.AGENT_TOOL_ENCRYPTION_KEY;
  if (!encryptionSecret) {
    throw new Error("API_KEY_ENCRYPTION_SECRET is required for encrypted DB backups.");
  }

  const dbHost = process.env.DB_HOST || "127.0.0.1";
  const dbPort = String(process.env.DB_PORT || "5432");
  const dbUser = process.env.DB_USERNAME || "postgres";
  const dbName = process.env.DB_DATABASE || "postgres";
  const dbPass = process.env.DB_PASSWORD || "";
  const pgEnv = { ...process.env, PGPASSWORD: dbPass };

  const backupDir = path.resolve(process.env.PAYMENT_BACKUP_DIR || "./backups/payments");
  fs.mkdirSync(backupDir, { recursive: true });

  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `shaivik-payments-${ts}.sql.enc`;
  const filePath = path.join(backupDir, fileName);

  const tableArgs = PAYMENT_TABLES.flatMap((t) => ["-t", t]);
  const dump = spawnSync(
    "pg_dump",
    ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", dbName, "--no-owner", "--no-acl", ...tableArgs],
    { env: pgEnv, maxBuffer: 50 * 1024 * 1024 },
  );

  if (dump.status !== 0) {
    throw new Error(`pg_dump failed: ${dump.stderr?.toString("utf8") || "unknown error"}`);
  }

  const encBuf = encryptBuffer(dump.stdout, encryptionSecret);
  fs.writeFileSync(filePath, encBuf, { mode: 0o600 });
  applyRetention(backupDir, Number(process.env.PAYMENT_BACKUP_MAX_FILES || 14));

  await AppDataSource.initialize();
  let restoreStatus = "NOT_TESTED";
  let secretVerified = false;
  let tableCounts = {};

  if (verifyRestore) {
    const tempDb = `shaivik_pay_restore_test_${Date.now()}`;
    let useTempSchema = false;
    const createRes = spawnSync(
      "psql",
      ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", dbName, "-c", `CREATE DATABASE "${tempDb}";`],
      { env: pgEnv },
    );
    if (createRes.status !== 0) {
      useTempSchema = true;
    }

    const tempSchema = `restore_verify_${Date.now()}`;
    const targetDb = useTempSchema ? dbName : tempDb;

    try {
      let sqlPlain = decryptBuffer(fs.readFileSync(filePath), encryptionSecret);
      sqlPlain = Buffer.concat([
        Buffer.from('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";\nCREATE EXTENSION IF NOT EXISTS "pgcrypto";\n', "utf8"),
        sqlPlain,
      ]);
      if (useTempSchema) {
        spawnSync(
          "psql",
          ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", targetDb, "-c", `CREATE SCHEMA "${tempSchema}";`],
          { env: pgEnv },
        );
        // Rewrite public schema references to the isolated temporary schema
        const rewritten = sqlPlain
          .toString("utf8")
          .replace(/SET search_path = .*?;/g, `SET search_path = "${tempSchema}";`)
          .replace(/\bpublic\./g, `"${tempSchema}".`);
        sqlPlain = Buffer.from(`SET search_path = "${tempSchema}";\n` + rewritten, "utf8");
      }

      const restoreRes = spawnSync(
        "psql",
        ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", targetDb, "-v", "ON_ERROR_STOP=1"],
        { env: pgEnv, input: sqlPlain, maxBuffer: 50 * 1024 * 1024 },
      );
      if (restoreRes.status !== 0) {
        restoreStatus = "FAIL";
        throw new Error(`Restore failed: ${restoreRes.stderr?.toString("utf8")}`);
      }

      const tblPrefix = useTempSchema ? `"${tempSchema}".` : "";
      // Check table counts in restored temp DB/schema
      for (const tbl of ["payment_merchants", "payment_applications", "payment_provider_configs", "payments", "payment_refunds", "payment_audit_logs", "payment_security_alerts"]) {
        const cntRes = spawnSync(
          "psql",
          ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", targetDb, "-tAc", `SELECT COUNT(*) FROM ${tblPrefix}${tbl};`],
          { env: pgEnv },
        );
        tableCounts[tbl] = Number((cntRes.stdout?.toString("utf8") || "0").trim());
      }

      // Verify encrypted provider credentials decrypt cleanly with the SAME key (never print secrets!)
      const credsRes = spawnSync(
        "psql",
        ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", targetDb, "-tAc", `SELECT key_id_encrypted || '|' || key_secret_encrypted FROM ${tblPrefix}payment_provider_configs WHERE key_id_encrypted IS NOT NULL AND key_secret_encrypted IS NOT NULL LIMIT 1;`],
        { env: pgEnv },
      );
      const pair = (credsRes.stdout?.toString("utf8") || "").trim();
      if (pair.includes("|")) {
        const [kIdEnc, kSecEnc] = pair.split("|");
        const encSvc = new PaymentEncryptionService();
        secretVerified = Boolean(encSvc.decrypt(kIdEnc) && encSvc.decrypt(kSecEnc));
      } else {
        secretVerified = true;
      }

      restoreStatus = secretVerified ? "PASS" : "FAIL";
    } finally {
      if (useTempSchema) {
        spawnSync(
          "psql",
          ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", dbName, "-c", `DROP SCHEMA IF EXISTS "${tempSchema}" CASCADE;`],
          { env: pgEnv },
        );
      } else {
        spawnSync(
          "psql",
          ["-h", dbHost, "-p", dbPort, "-U", dbUser, "-d", dbName, "-c", `DROP DATABASE IF EXISTS "${tempDb}";`],
          { env: pgEnv },
        );
      }
    }
  }

  await AppDataSource.query(
    `INSERT INTO payment_backup_audits
       (backup_created_at, backup_file_name, backup_size_bytes, encrypted, restore_tested_at, restore_status, encrypted_secret_verified, table_counts, notes)
     VALUES (NOW(), $1, $2, true, $3, $4, $5, $6::jsonb, $7)`,
    [
      fileName,
      encBuf.length,
      verifyRestore ? new Date() : null,
      restoreStatus,
      secretVerified,
      JSON.stringify(tableCounts),
      verifyRestore ? "Automated encrypted pg_dump + temp DB restore verification" : "Automated encrypted pg_dump",
    ],
  );

  console.log(
    JSON.stringify({
      status: "OK",
      backupFileName: fileName,
      sizeBytes: encBuf.length,
      encrypted: true,
      restoreStatus,
      encryptedSecretRestore: verifyRestore ? (secretVerified ? "PASS" : "FAIL") : "NOT_TESTED",
      tableCounts,
    }),
  );

  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error("BACKUP_ERROR:", err.message);
  process.exit(1);
});
