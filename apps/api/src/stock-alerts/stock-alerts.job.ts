import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BUSINESS_TIMEZONE } from '@jogylink/shared';
import { StockAlertsService } from './stock-alerts.service';

/**
 * M3 — the daily alert run at 00:05 Colombo, just after the date changes, so every batch is
 * re-staged for the new day before the owner opens the dashboard. A failure is logged and the
 * next run (or the owner's "Recalculate" button) catches up; nothing is left half-done because
 * each run is one transaction.
 */
@Injectable()
export class StockAlertsJob {
  private readonly logger = new Logger(StockAlertsJob.name);

  constructor(@Inject(StockAlertsService) private readonly alerts: StockAlertsService) {}

  @Cron('5 0 * * *', { name: 'm3-stock-alerts-daily', timeZone: BUSINESS_TIMEZONE })
  async runDaily(): Promise<void> {
    try {
      const r = await this.alerts.recalculate();
      this.logger.log(
        `Stock alerts for ${r.today}: ${r.created} raised, ${r.superseded} superseded, ` +
          `${r.resolved} auto-resolved, ${r.active} active`,
      );
    } catch (err) {
      this.logger.error('Daily stock alert run failed', err instanceof Error ? err.stack : err);
    }
  }
}
