import type { Cents, ClaimStatus, UnitType } from '@jogylink/shared';
import type { Db } from '../db/db.module';

/** Either the root Drizzle database or a transaction client passed into `db.transaction(...)`. */
export type DbClient = Db;

export const RETURN_CREDIT_LEDGER = 'RETURN_CREDIT_LEDGER';
export const RETURN_BATCH_LOOKUP = 'RETURN_BATCH_LOOKUP';
export const RETURN_SALE_LINE_LOOKUP = 'RETURN_SALE_LINE_LOOKUP';
export const RETURN_QUARANTINE_STOCK = 'RETURN_QUARANTINE_STOCK';

export interface ReturnCreditLedgerEntry {
  shopId: string;
  /** Unsigned positive cents. M6's CreditService applies the negative sign for `kind = 'return'`. */
  amountCents: Cents;
  /** Device return UUID — unique on `credit_entry.source_uuid` for idempotency. */
  sourceUuid: string;
  saleUuid?: string | null;
  occurredAt: Date;
  recordedBy?: string | null;
  note?: string | null;
}

/**
 * Port onto M6's `CreditService.recordReturn(entry, tx)`.
 * Runs inside the SAME PostgreSQL transaction that inserts the `return` row so a return and its
 * shop credit can never drift apart.
 */
export interface ReturnCreditLedgerPort {
  recordReturn(entry: ReturnCreditLedgerEntry, tx: DbClient): Promise<void>;
}

export interface BatchMetadata {
  supplierId: string | null;
  supplierName?: string | null;
  /** Purchase cost per pack (`piece`) or per 1 kg (`weight`) in integer cents. */
  unitCostCents: Cents | null;
}

/** Optional port onto M2's `batch` / `supplier` service once M2 lands on `main`. */
export interface ReturnBatchLookupPort {
  resolveBatchOrProductSupplier(
    params: {
      batchId: string | null;
      productId: string;
    },
    tx?: DbClient,
  ): Promise<BatchMetadata>;
  resolveSupplierNames?(supplierIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

/** Optional port onto M5's `sale_line` table to verify historical unit price on linked returns. */
export interface ReturnSaleLineLookupPort {
  findSaleLineUnitPriceCents(
    params: {
      saleUuid: string;
      saleLineNo: number;
      shopId: string;
      productId: string;
    },
    tx?: DbClient,
  ): Promise<Cents | null>;
}

/** M4 stock-location operations for return quarantine; all writes share the caller's transaction. */
export interface ReturnQuarantineStockPort {
  recordReturnToVanQuarantine(
    params: {
      returnId: string;
      productId: string;
      batchId: string | null;
      returnUnit: UnitType;
      qtyReturned: number;
      isPartial: boolean;
    },
    tx: DbClient,
  ): Promise<void>;

  moveReturnsToQuarantine(returnIds: readonly string[], tx: DbClient): Promise<void>;

  exitQuarantineOnClaimResolution(
    params: {
      claimId: string;
      returnIds: readonly string[];
      outcome: Exclude<ClaimStatus, 'claimed'>;
    },
    tx: DbClient,
  ): Promise<void>;
}

/** Handler interface M6's `POST /api/sync` dispatcher calls for `type === 'return'` events. */
export interface ReturnsSyncHandler {
  handleReturnEvent(
    rawPayload: unknown,
    userId: string,
    tx: DbClient,
  ): Promise<{ accepted: true; inserted: boolean }>;
}
