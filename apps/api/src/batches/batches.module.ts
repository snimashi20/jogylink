import { Module } from '@nestjs/common';
import { StockModule } from '../stock/stock.module';
import { BatchLookupService } from './batch-lookup.service';
import { BatchesController } from './batches.controller';
import { BatchesService } from './batches.service';

@Module({
  imports: [StockModule],
  controllers: [BatchesController],
  providers: [BatchesService, BatchLookupService],
  exports: [BatchesService, BatchLookupService],
})
export class BatchesModule {}
