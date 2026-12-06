import { Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { products } from '@jogylink/db';
import {
  classify,
  compareStageUrgency,
  eligibleBatches,
  EXPIRY_STAGE_URGENCY,
  fromCents,
  SELLABLE_LOCATIONS,
  toCents,
  type BatchAvailability,
  type ExpiryBatchListQuery,
  type ExpiryBatchListResponse,
  type ExpiryBatchRow,
  type ExpiryStage,
  type ExpirySummaryResponse,
  type WebEligibilityResponse,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import {
  BATCH_STOCK_SOURCE,
  type BatchStockRow,
  type BatchStockSource,
} from './batch-stock.source';
import { ExpiryPolicyService } from './expiry-policy.service';

const STAGES_BY_URGENCY = (Object.keys(EXPIRY_STAGE_URGENCY) as ExpiryStage[]).sort(
  compareStageUrgency,
);

/** Cost per unit (NUMERIC string) × quantity, in integer cents; null when the cost is unknown. */
function valueAtCostCents(row: BatchStockRow): number | null {
  return row.unitCost === null ? null : toCents(Number(row.unitCost)) * row.onHand;
}

export function toBatchAvailability(row: BatchStockRow): BatchAvailability {
  return {
    batchId: row.batchId,
    batchCode: row.batchCode,
    productId: row.productId,
    expiryDate: row.expiryDate,
    location: row.location,
    available: row.available,
    held: row.held,
  };
}

/**
 * M3 — batches with their computed expiry stage (A4 Inventory, the expiry alert screen, the A1
 * widget) and website eligibility (M8). Stages are computed on every request from today's
 * Colombo date; nothing here is stored.
 */
@Injectable()
export class ExpiryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(BATCH_STOCK_SOURCE) private readonly stock: BatchStockSource,
    @Inject(ExpiryPolicyService) private readonly policy: ExpiryPolicyService,
  ) {}

  /** Every batch-in-a-location with its stage, most urgent first. Empty locations are skipped. */
  async classifiedRows(filter: { productIds?: string[] } = {}): Promise<ExpiryBatchRow[]> {
    const rows = (await this.stock.list(filter)).filter((r) => r.onHand > 0);
    const productIds = [...new Set(rows.map((r) => r.productId))];
    const [policyFor, productRows] = await Promise.all([
      this.policy.policyFor(productIds),
      productIds.length
        ? this.db
            .select({ id: products.id, name: products.name, sku: products.sku })
            .from(products)
            .where(inArray(products.id, productIds))
        : Promise.resolve([]),
    ]);
    const productById = new Map(productRows.map((p) => [p.id, p]));
    const today = this.policy.today();

    return rows
      .map((row): ExpiryBatchRow => {
        const c = classify({
          expiryDate: row.expiryDate,
          today,
          policy: policyFor(row.productId),
          held: row.held,
          location: row.location,
        });
        const value = valueAtCostCents(row);
        const product = productById.get(row.productId);
        return {
          batchId: row.batchId,
          batchCode: row.batchCode,
          productId: row.productId,
          productName: product?.name ?? 'Unknown product',
          sku: product?.sku ?? '',
          supplierId: row.supplierId,
          location: row.location,
          expiryDate: row.expiryDate,
          daysRemaining: c.daysRemaining,
          stage: c.stage,
          reason: c.reason,
          qtyOnHand: row.onHand,
          available: row.available,
          held: row.held,
          unitCost: row.unitCost === null ? null : fromCents(toCents(Number(row.unitCost))),
          valueAtCost: value === null ? null : fromCents(value),
        };
      })
      .sort(
        (a, b) =>
          compareStageUrgency(a.stage, b.stage) ||
          (a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : 0) ||
          (a.batchId < b.batchId ? -1 : a.batchId > b.batchId ? 1 : 0) ||
          (a.location < b.location ? -1 : a.location > b.location ? 1 : 0),
      );
  }

  async listBatches(query: ExpiryBatchListQuery): Promise<ExpiryBatchListResponse> {
    const q = query.q?.toLowerCase();
    const filtered = (
      await this.classifiedRows(query.productId ? { productIds: [query.productId] } : {})
    ).filter(
      (r) =>
        (!query.stage || r.stage === query.stage) &&
        (!query.location || r.location === query.location) &&
        (!q ||
          r.productName.toLowerCase().includes(q) ||
          r.sku.toLowerCase().includes(q) ||
          r.batchCode.toLowerCase().includes(q)),
    );
    const start = (query.page - 1) * query.pageSize;
    return {
      today: this.policy.today(),
      items: filtered.slice(start, start + query.pageSize),
      page: query.page,
      pageSize: query.pageSize,
      total: filtered.length,
    };
  }

  /** Counts, units and value at cost per stage, over sellable stock (STORE and LORRY) only. */
  async summary(): Promise<ExpirySummaryResponse> {
    const rows = (await this.classifiedRows()).filter((r) =>
      SELLABLE_LOCATIONS.includes(r.location),
    );
    return {
      today: this.policy.today(),
      stages: STAGES_BY_URGENCY.map((stage) => {
        const inStage = rows.filter((r) => r.stage === stage);
        const costed = inStage.filter((r) => r.valueAtCost !== null);
        return {
          stage,
          batches: inStage.length,
          units: inStage.reduce((sum, r) => sum + r.qtyOnHand, 0),
          valueAtCost: fromCents(costed.reduce((sum, r) => sum + toCents(r.valueAtCost!), 0)),
          batchesWithoutCost: inStage.length - costed.length,
        };
      }),
    };
  }

  /** Per product: how much the website may sell now, and the expiry date it would ship first. */
  async webEligibility(productIds: readonly string[]): Promise<WebEligibilityResponse> {
    const ids = [...new Set(productIds)];
    const [rows, ctx] = await Promise.all([
      this.stock.list({ productIds: ids, locations: ['STORE'] }),
      this.policy.fefoContext(ids),
    ]);
    const batches = rows.map(toBatchAvailability);
    return ids.map((productId) => {
      const eligible = eligibleBatches(batches, productId, 'web', ctx);
      return {
        productId,
        eligibleQty: eligible.reduce((sum, e) => sum + e.batch.available, 0),
        nextExpiryDate: eligible[0]?.batch.expiryDate ?? null,
      };
    });
  }
}
