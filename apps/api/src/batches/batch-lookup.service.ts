import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import { batches, suppliers } from '@jogylink/db';
import { toCents } from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import type { BatchMetadata, ReturnBatchLookupPort } from '../returns/returns.ports';

/**
 * M2 adapter implementing M7's `ReturnBatchLookupPort` contract so M7's ReturnsModule can
 * resolve supplier attribution and batch purchase costs without M2 editing M7's module files.
 */
@Injectable()
export class BatchLookupService implements ReturnBatchLookupPort {
  constructor(@Inject(DB) private readonly db: Db) {}

  async resolveBatchOrProductSupplier(params: {
    batchId: string | null;
    productId: string;
  }): Promise<BatchMetadata> {
    if (params.batchId) {
      const [byBatch] = await this.db
        .select({
          supplierId: batches.supplierId,
          supplierName: suppliers.name,
          purchasePrice: batches.purchasePrice,
        })
        .from(batches)
        .innerJoin(suppliers, eq(batches.supplierId, suppliers.id))
        .where(eq(batches.id, params.batchId))
        .limit(1);

      if (byBatch) {
        return {
          supplierId: byBatch.supplierId,
          supplierName: byBatch.supplierName,
          unitCostCents: toCents(Number(byBatch.purchasePrice)),
        };
      }
    }

    const [latestForProduct] = await this.db
      .select({
        supplierId: batches.supplierId,
        supplierName: suppliers.name,
        purchasePrice: batches.purchasePrice,
      })
      .from(batches)
      .innerJoin(suppliers, eq(batches.supplierId, suppliers.id))
      .where(eq(batches.productId, params.productId))
      .orderBy(desc(batches.receivedAt), desc(batches.createdAt), desc(batches.id))
      .limit(1);

    if (!latestForProduct) {
      return { supplierId: null, supplierName: null, unitCostCents: null };
    }

    return {
      supplierId: latestForProduct.supplierId,
      supplierName: latestForProduct.supplierName,
      unitCostCents: toCents(Number(latestForProduct.purchasePrice)),
    };
  }

  async resolveSupplierNames(supplierIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const uniqueIds = Array.from(new Set(supplierIds.filter(Boolean)));
    if (uniqueIds.length === 0) return new Map();

    const rows = await this.db
      .select({ id: suppliers.id, name: suppliers.name })
      .from(suppliers)
      .where(inArray(suppliers.id, uniqueIds));

    return new Map(rows.map((r) => [r.id, r.name]));
  }
}
