import { Module } from '@nestjs/common';
import { ExpiryModule } from '../expiry/expiry.module';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseOrdersController, ReorderController } from './reordering.controller';
import { ReorderService } from './reorder.service';
import { StubSupplierSource, SUPPLIER_SOURCE } from './supplier.source';

/**
 * M3 — the reorder check and purchase orders. Reads stock, expiry policy and the clock from
 * `ExpiryModule`, suppliers from `SUPPLIER_SOURCE` (a stub until M2's tables land).
 */
@Module({
  imports: [ExpiryModule],
  controllers: [ReorderController, PurchaseOrdersController],
  providers: [
    ReorderService,
    PurchaseOrdersService,
    StubSupplierSource,
    { provide: SUPPLIER_SOURCE, useExisting: StubSupplierSource },
  ],
  exports: [ReorderService, PurchaseOrdersService, SUPPLIER_SOURCE],
})
export class ReorderingModule {}
