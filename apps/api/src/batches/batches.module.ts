import { Module } from '@nestjs/common';
import { BatchLookupService } from './batch-lookup.service';
import { BatchesController } from './batches.controller';
import { BatchesService } from './batches.service';

@Module({
  controllers: [BatchesController],
  providers: [BatchesService, BatchLookupService],
  exports: [BatchesService, BatchLookupService],
})
export class BatchesModule {}
