import { Module } from '@nestjs/common';
import { ExpiryModule } from '../expiry/expiry.module';
import { ReorderingModule } from '../reordering/reordering.module';
import { StockAlertsController } from './stock-alerts.controller';
import { StockAlertsJob } from './stock-alerts.job';
import { StockAlertsService } from './stock-alerts.service';

/**
 * M3 — the alert engine. Other modules import this module and call
 * `StockAlertsService.recalculateFor(productIds)` after their own events (M2 goods received,
 * M6 sale synced, M8 web order placed, M4 stock moved), so alerts follow the data the same day
 * instead of waiting for the 00:05 run.
 */
@Module({
  imports: [ExpiryModule, ReorderingModule],
  controllers: [StockAlertsController],
  providers: [StockAlertsService, StockAlertsJob],
  exports: [StockAlertsService],
})
export class StockAlertsModule {}
