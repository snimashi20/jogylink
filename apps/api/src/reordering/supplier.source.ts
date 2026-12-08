import type { ReorderSupplierOption } from '@jogylink/shared';

/** A supplier as M3 needs to see it: an id, a name for the PO, and whether it still takes orders. */
export interface SupplierRef {
  id: string;
  name: string;
  isActive: boolean;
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
  /** The suppliers that exist, by id, switched-off ones included. Unknown ids are left out. */
  suppliers(ids: readonly string[]): Promise<Map<string, SupplierRef>>;
  /** Every supplier option for these products (M2's ProductSupplier). */
  productOptions(productIds: readonly string[]): Promise<ProductSupplierRow[]>;
}

export const SUPPLIER_SOURCE = 'SUPPLIER_SOURCE';
