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
    console.log(
      "[PaymentWebhookRetryScheduler] Checking for due client webhook retries every 60 seconds.",
    );
    void this.run();
    this.timer = setInterval(() => void this.run(), this.intervalMs);
    this.timer.unref?.();
  }

  async run() {
    if (!this.isRunning || this.runInProgress) return;
    this.runInProgress = true;
    try {
      const result = await this.service.retryDueClientWebhooks();
      if (result?.processed > 0) {
        console.log(
          `[PaymentWebhookRetryScheduler] Retried ${result.processed} webhook(s) (${result.delivered} delivered, ${result.failed} failed).`,
        );
      }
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
