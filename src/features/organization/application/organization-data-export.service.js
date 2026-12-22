import { createHash } from "node:crypto";
import PDFDocument from "pdfkit";
import { In } from "typeorm";
import { AppError } from "../../../common/errors/AppError.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXCLUDED_ENTITIES = new Set(["AdminSession", "PasswordResetToken", "PlatformApiKey", "User", "OrganizationInvitation", "OrganizationBackup", "OrganizationBackupSchedule"]);
const RELATIONSHIP_COLUMNS = ["projectId", "agentId", "conversationId", "websiteId"];

export class OrganizationDataExportService {
  constructor(dataSource) {
    this.dataSource = dataSource;
  }

  async resolveOrganization(idOrSlug) {
    const repository = this.dataSource.getRepository("Organization");
    const organization = UUID_PATTERN.test(idOrSlug)
      ? await repository.findOneBy({ id: idOrSlug })
      : await repository.findOne({ where: { slug: idOrSlug } });
    if (!organization) throw new AppError("Organization not found.", 404, "ORGANIZATION_NOT_FOUND");
    return organization;
  }

  async createSnapshot(idOrSlug) {
    const organization = await this.resolveOrganization(idOrSlug);
    const tables = { organizations: [this.scrub(organization)] };
    const scopedEntities = this.dataSource.entityMetadatas
      .filter((metadata) => metadata.name !== "Organization" && !EXCLUDED_ENTITIES.has(metadata.name))
      .filter((metadata) => metadata.columns.some((column) => column.propertyName === "organizationId"))
      .sort((a, b) => a.name.localeCompare(b.name));
    const relatedIds = Object.fromEntries(RELATIONSHIP_COLUMNS.map((name) => [name, new Set()]));

    for (const metadata of scopedEntities) {
      const rows = await this.dataSource.getRepository(metadata.target).find({ where: { organizationId: organization.id } });
      tables[metadata.tableName] = rows.map((row) => this.scrub(row));
      for (const row of rows) {
        for (const property of RELATIONSHIP_COLUMNS) if (row[property]) relatedIds[property].add(row[property]);
        if (metadata.primaryColumns.length === 1) {
          const generatedProperty = `${metadata.name.charAt(0).toLowerCase()}${metadata.name.slice(1)}Id`;
          if (relatedIds[generatedProperty]) relatedIds[generatedProperty].add(row[metadata.primaryColumns[0].propertyName]);
        }
      }
    }

    for (const metadata of this.dataSource.entityMetadatas) {
      if (EXCLUDED_ENTITIES.has(metadata.name) || tables[metadata.tableName]) continue;
      const property = RELATIONSHIP_COLUMNS.find((candidate) =>
        relatedIds[candidate].size && metadata.columns.some((column) => column.propertyName === candidate),
      );
      if (!property) continue;
      const rows = await this.dataSource.getRepository(metadata.target).find({ where: { [property]: In([...relatedIds[property]]) } });
      if (rows.length) tables[metadata.tableName] = rows.map((row) => this.scrub(row));
    }

    const counts = Object.fromEntries(Object.entries(tables).map(([table, rows]) => [table, rows.length]));
    const organizationRef = { id: organization.id, name: organization.name, slug: organization.slug };
    const checksumInput = JSON.stringify({ organization: organizationRef, tables });
    return {
      format: "shaivik-organization-backup",
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      organization: organizationRef,
      manifest: {
        tableCount: Object.keys(tables).length,
        recordCount: Object.values(counts).reduce((sum, count) => sum + count, 0),
        recordsByTable: counts,
        checksum: { algorithm: "SHA-256", value: createHash("sha256").update(checksumInput).digest("hex") },
        omitted: "Authentication credentials, API keys, and secret values are excluded.",
      },
      tables,
    };
  }

  async createDownload(idOrSlug, format = "json") {
    const snapshot = await this.createSnapshot(idOrSlug);
    const safeSlug = snapshot.organization.slug.replace(/[^a-z0-9-]/gi, "-");
    const date = new Date().toISOString().slice(0, 10);
    const baseName = `${safeSlug}-${format === "json" ? "backup" : "export"}-${date}`;
    if (format === "json") return { filename: `${baseName}.json`, contentType: "application/json; charset=utf-8", body: JSON.stringify(snapshot, null, 2) };
    if (format === "csv") {
      const quote = (value) => {
        const raw = String(value ?? "");
        const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
        return `"${neutralized.replace(/"/g, '""')}"`;
      };
      const lines = ["table,id,record"];
      for (const [table, rows] of Object.entries(snapshot.tables)) {
        for (const row of rows) lines.push([table, row.id, JSON.stringify(row)].map(quote).join(","));
      }
      return { filename: `${baseName}.csv`, contentType: "text/csv; charset=utf-8", body: `\uFEFF${lines.join("\r\n")}` };
    }
    if (format === "txt") {
      const lines = [`${snapshot.organization.name} — Data export`, `Generated: ${snapshot.generatedAt}`, `Records: ${snapshot.manifest.recordCount}`, ""];
      for (const [table, rows] of Object.entries(snapshot.tables)) {
        lines.push(`## ${table} (${rows.length})`, ...rows.map((row) => JSON.stringify(row, null, 2)), "");
      }
      return { filename: `${baseName}.txt`, contentType: "text/plain; charset=utf-8", body: lines.join("\n") };
    }
    if (format === "pdf") {
      const body = await this.toPdf(snapshot);
      return { filename: `${baseName}.pdf`, contentType: "application/pdf", body };
    }
    throw new AppError("Unsupported export format.", 400, "EXPORT_FORMAT_INVALID");
  }

  toPdf(snapshot) {
    return new Promise((resolve, reject) => {
      const document = new PDFDocument({ size: "A4", margin: 48, bufferPages: true });
      const chunks = [];
      document.on("data", (chunk) => chunks.push(chunk));
      document.on("error", reject);
      document.on("end", () => resolve(Buffer.concat(chunks)));
      document.fontSize(20).text(`${snapshot.organization.name} — Data export`);
      document.moveDown(0.5).fontSize(10).fillColor("#475569")
        .text(`Generated ${snapshot.generatedAt} · ${snapshot.manifest.recordCount} records · SHA-256 ${snapshot.manifest.checksum.value}`);
      for (const [table, rows] of Object.entries(snapshot.tables)) {
        document.moveDown().fillColor("#0f172a").fontSize(14).text(`${table} (${rows.length})`);
        for (const row of rows) {
          document.moveDown(0.3).fillColor("#334155").fontSize(8)
            .text(JSON.stringify(row, null, 2), { width: 500, lineGap: 1 });
        }
      }
      document.end();
    });
  }

  scrub(value) {
    const sensitive = /(password|secret|token|credential|api.?key|private.?key|encrypted|key.?hash)/i;
    const visit = (item) => {
      if (Array.isArray(item)) return item.map(visit);
      if (item instanceof Date) return item.toISOString();
      if (Buffer.isBuffer(item)) return item.toString("base64");
      if (!item || typeof item !== "object") return item;
      return Object.fromEntries(Object.entries(item).filter(([key]) => !sensitive.test(key)).map(([key, nested]) => [key, visit(nested)]));
    };
    return visit(value);
  }
}
