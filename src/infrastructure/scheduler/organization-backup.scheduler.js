export class OrganizationBackupScheduler {
  constructor({ organizationBackupService, intervalMs = 5 * 60 * 1000 }) {
    this.service = organizationBackupService;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.isRunning = false;
    this.runInProgress = false;
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log("[OrganizationBackupScheduler] Checking for due monthly backups every 5 minutes.");
    void this.run();
    this.timer = setInterval(() => void this.run(), this.intervalMs);
    this.timer.unref?.();
  }

  async run() {
    if (!this.isRunning || this.runInProgress) return;
    this.runInProgress = true;
    try {
      const result = await this.service.runDueBackups();
      if (result.completed) console.log(`[OrganizationBackupScheduler] Created ${result.completed} monthly backup(s).`);
    } catch (error) {
      console.error("[OrganizationBackupScheduler] Backup scan failed:", error?.message || error);
    } finally {
      this.runInProgress = false;
    }
  }

  stop() {
    this.isRunning = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
