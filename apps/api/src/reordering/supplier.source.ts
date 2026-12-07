import { Injectable } from '@nestjs/common';
import type { ReorderSupplierOption } from '@jogylink/shared';

/** A supplier as M3 needs to see it: an id and a name for the PO and the call card. */
export interface SupplierRef {
  id: string;
  name: string;
}

/** One product a supplier can deliver, with the terms the reorder calculator needs. */
export interface ProductSupplierRow extends ReorderSupplierOption {
  productId: string;
}

/**
 * Where M3 reads suppliers from. M3 only READS this: suppliers and their terms belong to M2.
 * Swapped for the real tables without touching the reorder or purchase-order logic.
 */
export interface SupplierSource {
  /** The suppliers that exist, by id. Unknown ids are left out. */
  suppliers(ids: readonly string[]): Promise<Map<string, SupplierRef>>;
  /** Every supplier option for these products (M2's ProductSupplier). */
  productOptions(productIds: readonly string[]): Promise<ProductSupplierRow[]>;
}

export const SUPPLIER_SOURCE = 'SUPPLIER_SOURCE';

/**
 * TODO(M2): contract needed — replace with a Drizzle reader once M2's `supplier` table and a
 * product–supplier link (lead time, MOQ, agreed price, preferred flag, quality rating) are on
 * `main`. M2's current branch has only `supplier.lead_time_days` per supplier, with no MOQ,
 * price or preferred flag per product.
 *
 * Until then this returns whatever `supplierRows` and `optionRows` hold: nothing in production,
 * fixtures in tests.
 */
@Injectable()
export class StubSupplierSource implements SupplierSource {
  supplierRows: SupplierRef[] = [];
  optionRows: ProductSupplierRow[] = [];

  async suppliers(ids: readonly string[]): Promise<Map<string, SupplierRef>> {
    const wanted = new Set(ids);
    return new Map(
      this.supplierRows.filter((s) => wanted.has(s.id)).map((s) => [s.id, { ...s }] as const),
    );
  }

  async productOptions(productIds: readonly string[]): Promise<ProductSupplierRow[]> {
    const wanted = new Set(productIds);
    return this.optionRows.filter((o) => wanted.has(o.productId)).map((o) => ({ ...o }));
  }
}
