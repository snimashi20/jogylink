import { Module } from '@nestjs/common';
import { CreditModule } from '../credit/credit.module';
import { ReturnsModule } from '../returns/returns.module';
import { SalesModule } from '../sales/sales.module';
import { ShopSmsModule } from '../shop-sms/shop-sms.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

/**
 * M6 — offline sync.
 *
 * It owns no tables of its own. A sale becomes M5's `sale` rows plus a `sale` entry in M6's
 * credit ledger, a payment becomes a `payment` entry, and a return is handed to M7, so the van's
 * events are stored by the module that owns each one rather than copied into a table belonging
 * to sync.
 */
@Module({
  imports: [SalesModule, CreditModule, ReturnsModule, ShopSmsModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
