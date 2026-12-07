import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { batches, creditEntries, saleLines, sales, suppliers } from '@jogylink/db';
import { fromCents, toCents, type Cents } from '@jogylink/shared';
import { isUniqueViolation } from '../common/db-errors';
import { LedgerKeyConflict } from '../credit/credit.service';
import { DB, type Db } from '../db/db.module';
import type {
  BatchMetadata,
  DbClient,
  ReturnBatchLookupPort,
  ReturnCreditLedgerEntry,
  ReturnCreditLedgerPort,
  ReturnSaleLineLookupPort,
} from './returns.ports';

/**
 * Posts M7 shop return credits (`kind = 'return'`, negative rupees) directly inside the caller's
 * PostgreSQL transaction `tx`, enforcing the exact same `source_uuid` idempotency and conflict
 * invariants as M6's `CreditService` so a `return` row and its shop credit commit atomically.
 */
@Injectable()
export class DrizzleReturnCreditLedgerAdapter implements ReturnCreditLedgerPort {
  async recordReturn(entry: ReturnCreditLedgerEntry, tx: DbClient): Promise<void> {
    const magnitude = Math.abs(entry.amountCents);
    if (!Number.isInteger(magnitude) || magnitude === 0) {
      throw new RangeError(
        `Return credit ledger amount must be a positive integer number of cents, got ${entry.amountCents}.`,
      );
    }

    const signedCents = -magnitude;

    try {
      const [inserted] = await tx
        .insert(creditEntries)
        .values({
          shopId: entry.shopId,
          kind: 'return',
          amount: fromCents(signedCents).toFixed(2),
          sourceUuid: entry.sourceUuid,
          saleUuid: entry.saleUuid ?? null,
          dueDate: null,
          occurredAt: entry.occurredAt,
          recordedBy: entry.recordedBy ?? null,
          note: entry.note ?? null,
        })
        .onConflictDoNothing({ target: creditEntries.sourceUuid })
        .returning({ id: creditEntries.id });

      if (inserted) return;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }

    const [existing] = await tx
      .select()
      .from(creditEntries)
      .where(eq(creditEntries.sourceUuid, entry.sourceUuid))
      .limit(1);

    if (!existing) {
      throw new ConflictException(`The credit ledger refused return entry ${entry.sourceUuid}.`);
    }

    const differences: string[] = [];
    if (existing.shopId !== entry.shopId) differences.push('a different shop');
    if (existing.kind !== 'return') differences.push(`kind "${existing.kind}"`);
    if (toCents(Number(existing.amount)) !== signedCents) differences.push('a different amount');

    if (differences.length > 0) {
      throw new LedgerKeyConflict(
        `${entry.sourceUuid} is already recorded in credit_entry against ${differences.join(' and ')}.`,
      );
    }
  }
}

/**
 * Resolves supplier identity and batch purchase cost (`batch.purchase_price`) from M2's `batch`
 * and `supplier` tables. Falls back gracefully to `{ supplierId: null, unitCostCents: null }` when
 * no batch intake exists yet for a product.
 */
@Injectable()
export class DrizzleReturnBatchLookupAdapter implements ReturnBatchLookupPort {
  constructor(@Inject(DB) private readonly db: Db) {}

  async resolveBatchOrProductSupplier(
    params: {
      batchId: string | null;
      productId: string;
    },
    tx?: DbClient,
  ): Promise<BatchMetadata> {
    const client = tx ?? this.db;
    const [batch] = params.batchId
      ? await client
          .select({
            supplierId: batches.supplierId,
            purchasePrice: batches.purchasePrice,
          })
          .from(batches)
          .where(and(eq(batches.id, params.batchId), eq(batches.productId, params.productId)))
          .limit(1)
      : await client
          .select({
            supplierId: batches.supplierId,
            purchasePrice: batches.purchasePrice,
          })
          .from(batches)
          .where(eq(batches.productId, params.productId))
          .orderBy(desc(batches.receivedAt), desc(batches.createdAt))
          .limit(1);

    if (!batch) {
      return { supplierId: null, unitCostCents: null };
    }

    const costCents = toCents(Number(batch.purchasePrice));
    return {
      supplierId: batch.supplierId,
      unitCostCents: costCents > 0 ? costCents : null,
    };
  }

  async resolveSupplierNames(supplierIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    if (supplierIds.length === 0) return new Map();

    const rows = await this.db
      .select({ id: suppliers.id, name: suppliers.name })
      .from(suppliers)
      .where(inArray(suppliers.id, [...supplierIds]));

    return new Map(rows.map((r) => [r.id, r.name]));
  }
}

/**
 * Verifies historical unit prices against M5's `sale` and `sale_line` tables when a POS return
 * cites a specific receipt (`saleUuid` + 1-based `saleLineNo`).
 */
@Injectable()
export class DrizzleReturnSaleLineLookupAdapter implements ReturnSaleLineLookupPort {
  constructor(@Inject(DB) private readonly db: Db) {}

  async findSaleLineUnitPriceCents(
    params: {
      saleUuid: string;
      saleLineNo: number;
      shopId: string;
      productId: string;
    },
    tx?: DbClient,
  ): Promise<Cents | null> {
    const client = tx ?? this.db;
    const [sale] = await client
      .select({ id: sales.id })
      .from(sales)
      .where(
        and(
          eq(sales.id, params.saleUuid),
          eq(sales.shopId, params.shopId),
          eq(sales.status, 'completed'),
        ),
      )
      .limit(1);

    if (!sale) return null;

    const lines = await client
      .select({
        productId: saleLines.productId,
        unitPrice: saleLines.unitPrice,
      })
      .from(saleLines)
      .where(eq(saleLines.saleId, sale.id))
      .orderBy(asc(saleLines.id));

    const target = lines[params.saleLineNo - 1];
    if (!target || target.productId !== params.productId) {
      return null;
    }

    const priceCents = toCents(Number(target.unitPrice));
    return priceCents > 0 ? priceCents : null;
  }
}
