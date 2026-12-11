import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, count, desc, eq, gte, inArray, like, lte, sql } from 'drizzle-orm';
import { batches, products, routes, saleLines, sales, shops, users } from '@jogylink/db';
import {
  calculateSaleTotalsCents,
  classify,
  DEFAULT_ESTIMATED_COST_RATIO,
  DEFAULT_ROUTE_CYCLE_DAYS,
  expiryToday,
  formatThermalReceipt,
  fromCents,
  resolveSaleLineUnitPriceCents,
  toCents,
  type ConfirmSignature,
  type CreateSale,
  type ProductProfitReportResponse,
  type ProductProfitRow,
  type ReverseSale,
  type SaleListQuery,
  type SaleListResponse,
  type SaleResponse,
  type SalesSummaryResponse,
} from '@jogylink/shared';
import { isUniqueViolation } from '../common/db-errors';
import { ExpiryPolicyService } from '../expiry/expiry-policy.service';
import { DB, type Db } from '../db/db.module';
import { SettingsService } from '../settings/settings.service';

const moneyString = (cents: number): string => fromCents(cents).toFixed(2);

const COLOMBO_OFFSET = '+05:30';
const MAX_RECEIPT_RETRIES = 5;

function colomboDayStart(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000${COLOMBO_OFFSET}`);
}

function colomboDayEnd(isoDate: string): Date {
  return new Date(`${isoDate}T23:59:59.999${COLOMBO_OFFSET}`);
}

@Injectable()
export class SalesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(ExpiryPolicyService) private readonly expiryPolicy: ExpiryPolicyService,
  ) {}

  /**
   * Creates a sale transactionally.
   * Idempotent when `input.id` is provided: if the POS outbox replays an already-synced UUID,
   * the existing sale is returned without creating a duplicate bill.
   */
  async create(input: CreateSale, servedByUserId: string): Promise<SaleResponse> {
    if (input.id) {
      const [existing] = await this.db
        .select({ id: sales.id })
        .from(sales)
        .where(eq(sales.id, input.id))
        .limit(1);
      if (existing) {
        return this.get(existing.id);
      }
    }

    const [shop] = await this.db.select().from(shops).where(eq(shops.id, input.shopId)).limit(1);
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    const productIds = [...new Set(input.lines.map((l) => l.productId))];
    const productRows = await this.db
      .select()
      .from(products)
      .where(inArray(products.id, productIds));

    if (productRows.length !== productIds.length) {
      throw new NotFoundException('One or more products in the sale were not found');
    }
    const productById = new Map(productRows.map((p) => [p.id, p]));
    const defaultMarkup = await this.settings.get('retail_markup');
    const soldAt = input.soldAt ?? new Date();
    const saleDay = expiryToday(soldAt);

    // Load referenced M2 batches (by batchId or batchCode) for real landed cost & M3 expiry checks
    const requestedBatchIds = [
      ...new Set(input.lines.map((l) => l.batchId).filter((id): id is string => Boolean(id))),
    ];
    const requestedBatchCodes = [...new Set(input.lines.map((l) => l.batchCode))];

    const [batchRowsById, batchRowsByCode, policyFor] = await Promise.all([
      requestedBatchIds.length > 0
        ? this.db.select().from(batches).where(inArray(batches.id, requestedBatchIds))
        : Promise.resolve([]),
      requestedBatchCodes.length > 0
        ? this.db.select().from(batches).where(inArray(batches.batchCode, requestedBatchCodes))
        : Promise.resolve([]),
      this.expiryPolicy.policyFor(productIds),
    ]);

    const batchById = new Map(batchRowsById.map((b) => [b.id, b]));
    const batchByCode = new Map(batchRowsByCode.map((b) => [b.batchCode, b]));

    const preparedLines = input.lines.map((line) => {
      const product = productById.get(line.productId)!;
      const batch =
        (line.batchId ? batchById.get(line.batchId) : undefined) ?? batchByCode.get(line.batchCode);

      // If a real M2 batch exists, verify it belongs to this product and is not held/blocked on saleDay
      if (batch) {
        if (batch.productId !== product.id) {
          throw new BadRequestException(
            `Batch ${batch.batchCode} does not belong to product ${product.sku}`,
          );
        }
        const stage = classify({
          expiryDate: batch.expiryDate,
          today: saleDay,
          policy: policyFor(product.id),
          held: batch.held,
        });
        if (stage.stage === 'blocked') {
          throw new BadRequestException(
            `Batch ${batch.batchCode} (${product.name}) is blocked from sale (${stage.reason ?? 'expired'})`,
          );
        }
      }

      const wholesaleCents = toCents(Number(product.wholesalePrice));
      // Issue #57: honour caller-provided printed price snapshot when given (offline POS sync)
      const unitPriceCents =
        line.unitPriceCents !== undefined
          ? line.unitPriceCents
          : resolveSaleLineUnitPriceCents({
              wholesalePriceCents: wholesaleCents,
              priceType: line.priceType,
              defaultMarkup,
              markupOverride: product.retailMarkupOverride,
            });

      // Issue #57: weight products pass grams against price per kg; piece products pass packs
      const unitType = line.unitType ?? product.unitType;
      const lineTotalCents =
        unitType === 'weight'
          ? Math.round((unitPriceCents * line.qty) / 1000)
          : unitPriceCents * line.qty;

      // Prefer explicit cost > real M2 batch purchasePrice > fallback estimate
      const unitCostCents =
        line.unitCost !== undefined
          ? toCents(line.unitCost)
          : batch
            ? toCents(Number(batch.purchasePrice))
            : Math.round(wholesaleCents * DEFAULT_ESTIMATED_COST_RATIO);

      return {
        productId: product.id,
        batchId: line.batchId ?? batch?.id ?? null,
        batchCode: batch?.batchCode ?? line.batchCode,
        qty: line.qty,
        priceType: line.priceType,
        unitPriceCents,
        unitCostCents,
        lineTotalCents,
      };
    });

    const explicitReturnsCents =
      input.returns.length > 0
        ? input.returns.reduce((sum, r) => sum + toCents(r.amount), 0)
        : toCents(input.returnsDeducted);

    let totals;
    try {
      totals = calculateSaleTotalsCents({
        lineTotalsCents: preparedLines.map((l) => l.lineTotalCents),
        returnsDeductedCents: explicitReturnsCents,
        previousBalanceCents: toCents(input.previousBalance),
        paidAmountCents: toCents(input.paidAmount),
      });
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }

    const dueDate =
      input.dueDate !== undefined
        ? input.dueDate
        : totals.outstandingBalanceCents > 0
          ? new Date(soldAt.getTime() + DEFAULT_ROUTE_CYCLE_DAYS * 24 * 60 * 60 * 1000)
          : null;

    let routeLabel = input.routeLabel ?? null;
    if (!routeLabel && shop.routeId) {
      const [route] = await this.db
        .select()
        .from(routes)
        .where(eq(routes.id, shop.routeId))
        .limit(1);
      if (route) routeLabel = route.name;
    }

    let lastReceiptNo = input.receiptNo ?? '';

    for (let attempt = 0; attempt < MAX_RECEIPT_RETRIES; attempt++) {
      let receiptNo = input.receiptNo;
      try {
        const saleId = await this.db.transaction(async (tx) => {
          const resolvedReceiptNo = receiptNo ?? (await this.generateNextReceiptNo(tx, soldAt));
          receiptNo = resolvedReceiptNo;
          lastReceiptNo = resolvedReceiptNo;

          const [insertedSale] = await tx
            .insert(sales)
            .values({
              ...(input.id ? { id: input.id } : {}),
              receiptNo: resolvedReceiptNo,
              shopId: shop.id,
              routeLabel,
              soldAt,
              status: 'completed',
              goodsTotal: moneyString(totals.goodsTotalCents),
              returnsDeducted: moneyString(totals.returnsDeductedCents),
              netBill: moneyString(totals.netBillCents),
              previousBalance: moneyString(totals.previousBalanceCents),
              totalDue: moneyString(totals.totalDueCents),
              paidAmount: moneyString(totals.paidAmountCents),
              outstandingBalance: moneyString(totals.outstandingBalanceCents),
              paymentType: totals.paymentType,
              dueDate,
              signatureReceived: input.signatureReceived,
              signerName: input.signerName ?? null,
              signaturePhotoUrl: input.signaturePhotoUrl ?? null,
              signatureRefusedReason: input.signatureRefusedReason ?? null,
              returnsSnapshot: input.returns,
              servedBy: servedByUserId,
            })
            .returning({ id: sales.id });

          await tx.insert(saleLines).values(
            preparedLines.map((line) => ({
              saleId: insertedSale!.id,
              productId: line.productId,
              batchId: line.batchId,
              batchCode: line.batchCode,
              qty: line.qty,
              unitPrice: moneyString(line.unitPriceCents),
              unitCost: moneyString(line.unitCostCents),
              priceType: line.priceType,
              lineTotal: moneyString(line.lineTotalCents),
            })),
          );
          return insertedSale!.id;
        });

        return this.get(saleId);
      } catch (err) {
        if (!isUniqueViolation(err)) {
          throw err;
        }

        // Concurrent replay of the same client UUID: return the winning sale idempotently.
        if (input.id) {
          const [existing] = await this.db
            .select({ id: sales.id })
            .from(sales)
            .where(eq(sales.id, input.id))
            .limit(1);
          if (existing) {
            return this.get(existing.id);
          }
        }

        // Explicit caller-supplied receipt number collided with another sale.
        if (input.receiptNo) {
          throw new ConflictException(
            `A sale with receipt number "${input.receiptNo}" already exists`,
          );
        }

        // Auto-generated sequential receipt number collided under concurrency: retry.
        if (attempt === MAX_RECEIPT_RETRIES - 1) {
          throw new ConflictException(
            `Could not allocate a unique receipt number after ${MAX_RECEIPT_RETRIES} attempts (last tried "${lastReceiptNo}")`,
          );
        }
      }
    }

    throw new ConflictException('Could not allocate a unique receipt number');
  }

  async get(id: string): Promise<SaleResponse> {
    const [saleRow] = await this.db.select().from(sales).where(eq(sales.id, id)).limit(1);
    if (!saleRow) {
      throw new NotFoundException('Sale receipt not found');
    }
    const [hydrated] = await this.hydrateSales([saleRow]);
    return hydrated!;
  }

  async list(query: SaleListQuery): Promise<SaleListResponse> {
    const filters = [];
    if (query.shopId) filters.push(eq(sales.shopId, query.shopId));
    if (query.from) filters.push(gte(sales.soldAt, colomboDayStart(query.from)));
    if (query.to) filters.push(lte(sales.soldAt, colomboDayEnd(query.to)));

    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, [totalRow]] = await Promise.all([
      this.db
        .select()
        .from(sales)
        .where(where)
        .orderBy(desc(sales.soldAt), desc(sales.id))
        .limit(query.pageSize)
        .offset(offset),
      this.db.select({ total: count() }).from(sales).where(where),
    ]);

    return {
      items: await this.hydrateSales(rows),
      page: query.page,
      pageSize: query.pageSize,
      total: totalRow?.total ?? 0,
    };
  }

  /**
   * Confirms pen-signed receipt evidence (signer name + optional photo URL) or records
   * a shop signature refusal reason per Revised Solution Design v2.0 Section 4 Step 7.
   */
  async confirmSignature(id: string, input: ConfirmSignature): Promise<SaleResponse> {
    const trimmedSigner = input.signerName?.trim() || null;
    const trimmedRefusal = input.signatureRefusedReason?.trim() || null;
    const isSigned = Boolean(trimmedSigner) && !trimmedRefusal;

    const [updated] = await this.db
      .update(sales)
      .set({
        signatureReceived: isSigned,
        signerName: trimmedSigner,
        signaturePhotoUrl: input.signaturePhotoUrl?.trim() || null,
        signatureRefusedReason: trimmedRefusal,
      })
      .where(eq(sales.id, id))
      .returning({ id: sales.id });

    if (!updated) {
      throw new NotFoundException('Sale receipt not found');
    }
    return this.get(updated.id);
  }

  /**
   * Controlled append-only reversal (Revised Solution Design v2.0 Section 6 & Section 10).
   * Sales are never hard-deleted; reversing a sale records `status = 'reversed'`, `reversal_reason`,
   * and `reversed_at`, and excludes the reversed sale from active financial totals.
   */
  async reverseSale(id: string, input: ReverseSale): Promise<SaleResponse> {
    const [updated] = await this.db
      .update(sales)
      .set({
        status: 'reversed',
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
      })
      .where(and(eq(sales.id, id), eq(sales.status, 'completed')))
      .returning({ id: sales.id });

    if (!updated) {
      const [existing] = await this.db
        .select({ id: sales.id, status: sales.status })
        .from(sales)
        .where(eq(sales.id, id))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Sale receipt not found');
      }
      throw new ConflictException('Sale receipt has already been reversed');
    }
    return this.get(updated.id);
  }

  async getFormattedReceipt(id: string): Promise<{ sale: SaleResponse; thermalText: string }> {
    const sale = await this.get(id);
    const thermalText = formatThermalReceipt(sale);
    return { sale, thermalText };
  }

  /**
   * M5 Dashboard Widgets query (A1): Today's sales & Cash collected for the selected date range.
   * Excludes reversed sales per append-only financial integrity rules.
   */
  async getSummary(from: string, to: string): Promise<SalesSummaryResponse> {
    const startDate = colomboDayStart(from);
    const endDate = colomboDayEnd(to);

    const rows = await this.db
      .select()
      .from(sales)
      .where(
        and(
          gte(sales.soldAt, startDate),
          lte(sales.soldAt, endDate),
          eq(sales.status, 'completed'),
        ),
      );

    let netSalesCents = 0;
    let cashCollectedCents = 0;
    let creditIssuedCents = 0;
    let returnsDeductedCents = 0;

    for (const row of rows) {
      const netCents = toCents(Number(row.netBill));
      const paidCents = toCents(Number(row.paidAmount));
      const returnsCents = toCents(Number(row.returnsDeducted));
      netSalesCents += netCents;
      cashCollectedCents += paidCents;
      creditIssuedCents += Math.max(0, netCents - paidCents);
      returnsDeductedCents += returnsCents;
    }

    return {
      from,
      to,
      salesCount: rows.length,
      totalNetSales: fromCents(netSalesCents),
      totalCashCollected: fromCents(cashCollectedCents),
      totalCreditIssued: fromCents(creditIssuedCents),
      totalReturnsDeducted: fromCents(returnsDeductedCents),
    };
  }

  /**
   * M5 Report Section query (A12): Best & worst sellers and profit per product, batch, and channel.
   * Excludes reversed sales per append-only financial integrity rules.
   */
  async getProductProfitReport(from: string, to: string): Promise<ProductProfitReportResponse> {
    const startDate = colomboDayStart(from);
    const endDate = colomboDayEnd(to);

    const matchingSales = await this.db
      .select({ id: sales.id })
      .from(sales)
      .where(
        and(
          gte(sales.soldAt, startDate),
          lte(sales.soldAt, endDate),
          eq(sales.status, 'completed'),
        ),
      );

    if (matchingSales.length === 0) {
      return { from, to, rows: [], bestSellers: [], worstSellers: [] };
    }

    const saleIds = matchingSales.map((s) => s.id);
    const [lines, allProducts] = await Promise.all([
      this.db.select().from(saleLines).where(inArray(saleLines.saleId, saleIds)),
      this.db.select().from(products),
    ]);

    const productMap = new Map(allProducts.map((p) => [p.id, p]));
    const grouped = new Map<
      string,
      {
        productId: string;
        sku: string;
        productName: string;
        batchCode: string;
        priceType: 'wholesale' | 'retail';
        unitsSold: number;
        revenueCents: number;
        costCents: number;
      }
    >();

    for (const line of lines) {
      const product = productMap.get(line.productId);
      const key = `${line.productId}::${line.batchCode}::${line.priceType}`;
      const existing = grouped.get(key) ?? {
        productId: line.productId,
        sku: product?.sku ?? 'UNKNOWN',
        productName: product?.name ?? 'Unknown Product',
        batchCode: line.batchCode,
        priceType: line.priceType,
        unitsSold: 0,
        revenueCents: 0,
        costCents: 0,
      };

      existing.unitsSold += line.qty;
      existing.revenueCents += toCents(Number(line.lineTotal));
      const lineUnitCostCents = toCents(Number(line.unitCost));
      existing.costCents +=
        product?.unitType === 'weight'
          ? Math.round((lineUnitCostCents * line.qty) / 1000)
          : lineUnitCostCents * line.qty;
      grouped.set(key, existing);
    }

    const rows: ProductProfitRow[] = [...grouped.values()]
      .map((g) => {
        const profitCents = g.revenueCents - g.costCents;
        const marginPercent =
          g.revenueCents > 0 ? Number(((profitCents / g.revenueCents) * 100).toFixed(1)) : 0;
        return {
          productId: g.productId,
          sku: g.sku,
          productName: g.productName,
          batchCode: g.batchCode,
          priceType: g.priceType,
          unitsSold: g.unitsSold,
          revenue: fromCents(g.revenueCents),
          estimatedCost: fromCents(g.costCents),
          grossProfit: fromCents(profitCents),
          marginPercent,
        };
      })
      .sort((a, b) => b.unitsSold - a.unitsSold);

    const bestSellers = rows.slice(0, 5);
    const worstSellers = [...rows].sort((a, b) => a.unitsSold - b.unitsSold).slice(0, 5);

    return {
      from,
      to,
      rows,
      bestSellers,
      worstSellers,
    };
  }

  private async hydrateSales(saleRows: Array<typeof sales.$inferSelect>): Promise<SaleResponse[]> {
    if (saleRows.length === 0) return [];

    const saleIds = saleRows.map((s) => s.id);
    const shopIds = [...new Set(saleRows.map((s) => s.shopId))];
    const userIds = [...new Set(saleRows.map((s) => s.servedBy))];

    const [lineRows, shopRows, userRows] = await Promise.all([
      this.db.select().from(saleLines).where(inArray(saleLines.saleId, saleIds)),
      this.db.select().from(shops).where(inArray(shops.id, shopIds)),
      this.db.select().from(users).where(inArray(users.id, userIds)),
    ]);

    const productIds = [...new Set(lineRows.map((l) => l.productId))];
    const productRows =
      productIds.length > 0
        ? await this.db.select().from(products).where(inArray(products.id, productIds))
        : [];

    const shopMap = new Map(shopRows.map((s) => [s.id, s]));
    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const productMap = new Map(productRows.map((p) => [p.id, p]));

    const linesBySaleId = new Map<string, typeof lineRows>();
    for (const line of lineRows) {
      const list = linesBySaleId.get(line.saleId) ?? [];
      list.push(line);
      linesBySaleId.set(line.saleId, list);
    }

    return saleRows.map((row) => {
      const shop = shopMap.get(row.shopId);
      const servedBy = userMap.get(row.servedBy);
      const lines = (linesBySaleId.get(row.id) ?? []).map((line) => {
        const product = productMap.get(line.productId);
        return {
          id: line.id,
          productId: line.productId,
          productSku: product?.sku ?? 'UNKNOWN',
          productName: product?.name ?? 'Unknown Product',
          batchId: line.batchId,
          batchCode: line.batchCode,
          qty: line.qty,
          unitPrice: Number(line.unitPrice),
          unitCost: Number(line.unitCost),
          priceType: line.priceType,
          lineTotal: Number(line.lineTotal),
        };
      });

      return {
        id: row.id,
        receiptNo: row.receiptNo,
        shopId: row.shopId,
        shopCode: shop?.code ?? 'UNKNOWN',
        shopName: shop?.name ?? 'Unknown Shop',
        shopLocality: shop?.locality ?? null,
        shopPhone: shop?.phone ?? null,
        routeLabel: row.routeLabel,
        soldAt: row.soldAt,
        status: row.status,
        reversalReason: row.reversalReason ?? null,
        reversedAt: row.reversedAt ?? null,
        goodsTotal: Number(row.goodsTotal),
        returnsDeducted: Number(row.returnsDeducted),
        netBill: Number(row.netBill),
        previousBalance: Number(row.previousBalance),
        totalDue: Number(row.totalDue),
        paidAmount: Number(row.paidAmount),
        outstandingBalance: Number(row.outstandingBalance),
        paymentType: row.paymentType,
        dueDate: row.dueDate,
        signatureReceived: row.signatureReceived,
        signerName: row.signerName,
        signaturePhotoUrl: row.signaturePhotoUrl ?? null,
        signatureRefusedReason: row.signatureRefusedReason ?? null,
        servedById: row.servedBy,
        servedByName: servedBy?.name ?? 'Worker',
        lines,
        returns: row.returnsSnapshot ?? [],
      };
    });
  }

  private async generateNextReceiptNo(tx: Pick<Db, 'select'>, date: Date): Promise<string> {
    const colomboYear = new Date(date.getTime() + 5.5 * 60 * 60 * 1000).getUTCFullYear();
    const prefix = `INV-${colomboYear}-`;
    const pattern = `^INV-${colomboYear}-([0-9]+)$`;

    const [row] = await tx
      .select({
        maxSeq: sql<number>`coalesce(max(substring(${sales.receiptNo} from ${pattern})::int), 0)`,
      })
      .from(sales)
      .where(like(sales.receiptNo, `${prefix}%`));

    const nextSeq = Number(row?.maxSeq ?? 0) + 1;
    return `${prefix}${String(nextSeq).padStart(5, '0')}`;
  }
}
