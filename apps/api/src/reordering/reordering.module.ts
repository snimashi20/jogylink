import { Module } from '@nestjs/common';
import { ExpiryModule } from '../expiry/expiry.module';
import { DrizzleSupplierSource } from '../product-suppliers/drizzle-supplier.source';
import { ProductSuppliersModule } from '../product-suppliers/product-suppliers.module';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseOrdersController, ReorderController } from './reordering.controller';
import { ReorderService } from './reorder.service';
import { SUPPLIER_SOURCE } from './supplier.source';

/**
 * M3 — the reorder check and purchase orders. Reads stock, expiry policy and the clock from
 * `ExpiryModule`, and suppliers through `SUPPLIER_SOURCE`, which M2's `DrizzleSupplierSource`
 * answers from the `supplier` and `product_supplier` tables.
 */
@Module({
  imports: [ExpiryModule, ProductSuppliersModule],
  controllers: [ReorderController, PurchaseOrdersController],
  providers: [
    ReorderService,
    PurchaseOrdersService,
    { provide: SUPPLIER_SOURCE, useExisting: DrizzleSupplierSource },
  ],
  exports: [ReorderService, PurchaseOrdersService, SUPPLIER_SOURCE],
})
export class ReorderingModule {}
