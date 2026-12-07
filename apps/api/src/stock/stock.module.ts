import { Module } from '@nestjs/common';
import { BATCH_STOCK_SOURCE } from '../expiry/batch-stock.source';
import { SettingsModule } from '../settings/settings.module';
import { STOCK_RECEIPT_PORT, WEB_ORDER_STOCK_RESERVATION } from './stock.ports';
import { StockController } from './stock.controller';
import { StockService } from './stock.service';

@Module({
  imports: [SettingsModule],
  controllers: [StockController],
  providers: [
    StockService,
    { provide: BATCH_STOCK_SOURCE, useExisting: StockService },
    { provide: STOCK_RECEIPT_PORT, useExisting: StockService },
    { provide: WEB_ORDER_STOCK_RESERVATION, useExisting: StockService },
  ],
  exports: [StockService, BATCH_STOCK_SOURCE, STOCK_RECEIPT_PORT, WEB_ORDER_STOCK_RESERVATION],
})
export class StockModule {}
