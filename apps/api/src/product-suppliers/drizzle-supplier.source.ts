import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { productSuppliers, suppliers } from '@jogylink/db';
import { fromCents, toCents } from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import type {
  ProductSupplierRow,
  SupplierRef,
  SupplierSource,
} from '../reordering/supplier.source';

/**
 * M2 adapter implementing M3's `SupplierSource` port.
 *
 * Exported from `ProductSuppliersModule` so M3's `ReorderingModule` can wire
 * `{ provide: SUPPLIER_SOURCE, useExisting: DrizzleSupplierSource }` without M2 modifying M3's
 * module or tests.
 */
@Injectable()
export class DrizzleSupplierSource implements SupplierSource {
  constructor(@Inject(DB) private readonly db: Db) {}

  async suppliers(ids: readonly string[]): Promise<Map<string, SupplierRef>> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return new Map();

    const rows = await this.db
      .select({ id: suppliers.id, name: suppliers.name, isActive: suppliers.isActive })
      .from(suppliers)
      .where(inArray(suppliers.id, uniqueIds));

    return new Map(rows.map((r) => [r.id, r]));
  }

  async productOptions(productIds: readonly string[]): Promise<ProductSupplierRow[]> {
    const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
    if (uniqueIds.length === 0) return [];

    const rows = await this.db
      .select({
        productId: productSuppliers.productId,
        supplierId: productSuppliers.supplierId,
        name: suppliers.name,
        agreedPrice: productSuppliers.agreedPrice,
        leadTimeDays: productSuppliers.leadTimeDays,
        qualityRating: suppliers.qualityRating,
        moq: productSuppliers.moq,
        isPreferred: productSuppliers.isPreferred,
      })
      .from(productSuppliers)
      .innerJoin(suppliers, eq(productSuppliers.supplierId, suppliers.id))
      .where(and(inArray(productSuppliers.productId, uniqueIds), eq(suppliers.isActive, true)))
      .orderBy(
        desc(productSuppliers.isPreferred),
        asc(productSuppliers.agreedPrice),
        asc(suppliers.name),
      );

    return rows.map((row) => ({
      productId: row.productId,
      supplierId: row.supplierId,
      name: row.name,
      price: fromCents(toCents(Number(row.agreedPrice))),
      leadTimeDays: row.leadTimeDays,
      qualityRating: row.qualityRating,
      moq: row.moq,
      isPreferred: row.isPreferred,
    }));
  }
}
