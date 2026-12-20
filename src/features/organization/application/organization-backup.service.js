import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { LessThanOrEqual } from "typeorm";
import { OrganizationBackupOrmEntity, OrganizationBackupScheduleOrmEntity } from "../infrastructure/database/organization-backup.orm-entities.js";
import { AppError } from "../../../common/errors/AppError.js";

const gzipAsync = promisify(gzip);
const RETENTION_COUNT = 12;

function nextMonthlyRun(from = new Date()) {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1, 2, 0, 0));
}

function monthPeriod(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export class OrganizationBackupService {
  constructor({ dataSource, organizationDataExportService }) {
    this.dataSource = dataSource;
    this.organizationDataExportService = organizationDataExportService;
    this.scheduleRepository = dataSource.getRepository(OrganizationBackupScheduleOrmEntity);
    this.backupRepository = dataSource.getRepository(OrganizationBackupOrmEntity);
  }

  async getManagement(organizationIdOrSlug) {
    const organization = await this.organizationDataExportService.resolveOrganization(organizationIdOrSlug);
    const [schedule, backups] = await Promise.all([
      this.scheduleRepository.findOneBy({ organizationId: organization.id }),
      this.backupRepository.find({
        where: { organizationId: organization.id },
        select: { id: true, period: true, status: true, fileName: true, checksum: true, sizeBytes: true, errorMessage: true, createdAt: true, completedAt: true },
        order: { createdAt: "DESC" },
        take: RETENTION_COUNT,
      }),
    ]);
    return {
      schedule: schedule || { enabled: false, nextRunAt: null },
      backups: backups.map((backup) => ({ ...backup, sizeBytes: backup.sizeBytes === null ? null : Number(backup.sizeBytes) })),
      retentionCount: RETENTION_COUNT,
      scheduleDescription: "Runs at 02:00 UTC on the first day of each month. Keeps the 12 most recent monthly backups.",
    };
  }

  async setSchedule(organizationIdOrSlug, enabled) {
    const organization = await this.organizationDataExportService.resolveOrganization(organizationIdOrSlug);
    let schedule = await this.scheduleRepository.findOneBy({ organizationId: organization.id });
    if (!schedule) {
      schedule = this.scheduleRepository.create({ organizationId: organization.id });
    }
    schedule.enabled = enabled === true;
    schedule.nextRunAt = schedule.enabled ? nextMonthlyRun() : null;
    await this.scheduleRepository.save(schedule);
    return this.getManagement(organization.id);
  }

  async download(organizationIdOrSlug, backupId) {
    const organization = await this.organizationDataExportService.resolveOrganization(organizationIdOrSlug);
    const backup = await this.backupRepository.createQueryBuilder("backup")
      .addSelect("backup.compressedData")
      .where("backup.id = :backupId", { backupId })
      .andWhere("backup.organizationId = :organizationId", { organizationId: organization.id })
      .andWhere("backup.status = :status", { status: "COMPLETED" })
      .getOne();
    if (!backup?.compressedData) throw new AppError("Completed backup not found.", 404, "BACKUP_NOT_FOUND");
    return {
      filename: backup.fileName || `${organization.slug}-backup-${backup.period}.json.gz`,
      body: backup.compressedData,
      checksum: backup.checksum,
    };
  }

  async runDueBackups(now = new Date()) {
    const dueSchedules = await this.scheduleRepository.find({
      where: { enabled: true, nextRunAt: LessThanOrEqual(now) },
    });
    let completed = 0;
    for (const schedule of dueSchedules) {
      try {
        if (await this.createScheduledBackup(schedule, now)) completed += 1;
      } catch (error) {
        console.error(`[OrganizationBackupService] Scheduled backup failed for ${schedule.organizationId}:`, error?.message || error);
      }
    }
    return { completed };
  }

  async createScheduledBackup(schedule, now) {
    const period = monthPeriod(now);
    const insert = await this.backupRepository.createQueryBuilder()
      .insert()
      .values({ organizationId: schedule.organizationId, period, status: "RUNNING" })
      .orIgnore()
      .returning(["id"])
      .execute();
    let backupId = insert.identifiers?.[0]?.id;

    if (!backupId) {
      const existing = await this.backupRepository.findOneBy({ organizationId: schedule.organizationId, period });
      if (!existing) return false;
      const retry = await this.backupRepository.createQueryBuilder()
        .update()
        .set({ status: "RUNNING", errorMessage: null, createdAt: now })
        .where("id = :id", { id: existing.id })
        .andWhere("(status = :failed OR (status = :running AND created_at < :staleBefore))", {
          failed: "FAILED",
          running: "RUNNING",
          staleBefore: new Date(now.getTime() - 60 * 60 * 1000),
        })
        .execute();
      if (!retry.affected) return false;
      backupId = existing.id;
    }

    try {
      const snapshot = await this.organizationDataExportService.createSnapshot(schedule.organizationId);
      const body = Buffer.from(JSON.stringify(snapshot));
      const compressedData = await gzipAsync(body, { level: 9 });
      await this.backupRepository.update(backupId, {
        status: "COMPLETED",
        fileName: `${snapshot.organization.slug}-backup-${period}.json.gz`,
        compressedData,
        checksum: snapshot.manifest.checksum.value,
        sizeBytes: compressedData.length,
        completedAt: new Date(),
        errorMessage: null,
      });
      await this.scheduleRepository.update(schedule.id, { nextRunAt: nextMonthlyRun(now) });
      await this.pruneHistory(schedule.organizationId);
      return true;
    } catch (error) {
      await this.backupRepository.update(backupId, {
        status: "FAILED",
        errorMessage: String(error?.message || "Backup generation failed.").slice(0, 2000),
      });
      throw error;
    }
  }

  async pruneHistory(organizationId) {
    const oldBackups = await this.backupRepository.find({
      where: { organizationId },
      select: { id: true },
      order: { createdAt: "DESC" },
      skip: RETENTION_COUNT,
    });
    if (oldBackups.length) await this.backupRepository.delete(oldBackups.map(({ id }) => id));
  }
}
