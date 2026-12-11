import { Injectable } from '@nestjs/common';
import type { StockLocation } from '@jogylink/shared';

/**
 * One batch's stock in one location, as M3 needs to see it. M3 only READS this; moving stock
 * belongs to M4, creating batches to M2.
 */
export interface BatchStockRow {
  batchId: string;
  /** The code printed on the label, e.g. B-20260815. */
  batchCode: string;
  productId: string;
  supplierId: string | null;
  /** `YYYY-MM-DD`. */
  expiryDate: string;
  location: StockLocation;
  /** Physically present. */
  onHand: number;
  /** On hand minus active website reservations (never negative). */
  available: number;
  /** Hold / recall flag on the batch. */
  held: boolean;
  /** Purchase / landed cost per unit as a NUMERIC(12,2) string, or null when unknown. */
  unitCost: string | null;
}

export interface BatchStockFilter {
  productIds?: readonly string[];
  locations?: readonly StockLocation[];
}

/** Where M3 reads batch + stock from. M4's StockService implements this port. */
export interface BatchStockSource {
  list(filter?: BatchStockFilter): Promise<BatchStockRow[]>;
}

export const BATCH_STOCK_SOURCE = 'BATCH_STOCK_SOURCE';

@Injectable()
export class StubBatchStockSource implements BatchStockSource {
  rows: BatchStockRow[] = [];

  async list(filter: BatchStockFilter = {}): Promise<BatchStockRow[]> {
    const products = filter.productIds ? new Set(filter.productIds) : null;
    const locations = filter.locations ? new Set(filter.locations) : null;
    return this.rows
      .filter((row) => (products ? products.has(row.productId) : true))
      .filter((row) => (locations ? locations.has(row.location) : true))
      .map((row) => ({ ...row }));
  }
}
