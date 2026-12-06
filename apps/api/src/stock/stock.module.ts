import { Module } from '@nestjs/common';
import { BATCH_STOCK_SOURCE } from '../expiry/batch-stock.source';
import { STOCK_RECEIPT_PORT } from './stock.ports';
import { StockController } from './stock.controller';
import { StockService } from './stock.service';

@Module({
  controllers: [StockController],
  providers: [
    StockService,
    { provide: BATCH_STOCK_SOURCE, useExisting: StockService },
    { provide: STOCK_RECEIPT_PORT, useExisting: StockService },
  ],
  exports: [StockService, BATCH_STOCK_SOURCE, STOCK_RECEIPT_PORT],
})
export class StockModule {}
