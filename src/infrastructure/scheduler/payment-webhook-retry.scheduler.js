export class PaymentWebhookRetryScheduler {
  constructor({ shaivikPaymentsService, intervalMs = 60 * 1000 }) {
    this.service = shaivikPaymentsService;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.isRunning = false;
    this.runInProgress = false;
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    void this.run();
    this.timer = setInterval(() => void this.run(), this.intervalMs);
    this.timer.unref?.();
  }

  async run() {
    if (!this.isRunning || this.runInProgress) return;
    this.runInProgress = true;
    try {
      const result = await this.service.retryDueClientWebhooks();
    } catch (error) {
      console.error(
        "[PaymentWebhookRetryScheduler] Retry scan failed:",
        error?.message || error,
      );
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
