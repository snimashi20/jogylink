import {
  calculateSaleTotalsCents,
  DEFAULT_ESTIMATED_COST_RATIO,
  DEFAULT_ROUTE_CYCLE_DAYS,
  fromCents,
  toCents,
  type ConfirmSignature,
  type CreateSale,
  type ExpiryStage,
  type ReturnDeductionInput,
  type SaleResponse,
} from '@jogylink/shared';
import type { PaymentMethod } from '../storage/records';

export interface PosShopSummary {
  id: string;
  code: string;
  name: string;
  locality: string | null;
  phone: string | null;
  routeLabel: string;
  outstandingBalance: number;
  lastPaidAmount: number | null;
  lastPaidDate: string | null;
  overdueDays: number;
}

export interface PosSellableItem {
  productId: string;
  sku: string;
  name: string;
  wholesalePrice: number;
  batchId: string | null;
  batchCode: string;
  expiryStage: ExpiryStage;
  daysLeft: number;
  qtyOnVan: number;
}

export interface PosSyncStatus {
  pending: number;
  lastSyncedAt: Date | null;
}

export interface PosBillingRepository {
  getRouteShops(query?: string): Promise<PosShopSummary[]>;
  getShopById(shopId: string): Promise<PosShopSummary | null>;
  getSellableVanCatalog(query?: string): Promise<PosSellableItem[]>;
  saveSale(
    input: CreateSale,
    servedByName: string,
    paymentMethod?: PaymentMethod,
  ): Promise<SaleResponse>;
  confirmSignature(saleId: string, input: string | ConfirmSignature): Promise<SaleResponse>;
  getSaleById(saleId: string): Promise<SaleResponse | null>;
  getSyncStatus(): PosSyncStatus;
}

/**
 * Default offline-capable repository implementation used until M6 binds the SQLite outbox adapter
 * via `setPosBillingRepository()`.
 */
export class InMemoryOfflineBillingRepository implements PosBillingRepository {
  private shops: PosShopSummary[] = [
    {
      id: '11111111-1111-4111-8111-111111111101',
      code: 'SH-0142',
      name: 'Nimal Stores',
      locality: 'Horana',
      phone: '0771234567',
      routeLabel: 'Route A  Day 3',
      outstandingBalance: 2400,
      lastPaidAmount: 3000,
      lastPaidDate: '22/10/2026',
      overdueDays: 2,
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      code: 'SH-0148',
      name: 'Sunil Traders',
      locality: 'Bandaragama',
      phone: '0719876543',
      routeLabel: 'Route A  Day 3',
      outstandingBalance: 0,
      lastPaidAmount: 4500,
      lastPaidDate: '01/11/2026',
      overdueDays: 0,
    },
  ];

  private catalog: PosSellableItem[] = [
    {
      productId: '22222222-2222-4222-8222-222222222201',
      sku: 'KD-250',
      name: 'Kalu Dodol 250g',
      wholesalePrice: 150,
      batchId: '33333333-3333-4333-8333-333333333301',
      batchCode: 'B-20260815',
      expiryStage: 'safe',
      daysLeft: 84,
      qtyOnVan: 60,
    },
    {
      productId: '22222222-2222-4222-8222-222222222202',
      sku: 'AL-12',
      name: 'Aluwa Pack 12',
      wholesalePrice: 200,
      batchId: '33333333-3333-4333-8333-333333333302',
      batchCode: 'B-20260902',
      expiryStage: 'watch',
      daysLeft: 38,
      qtyOnVan: 40,
    },
    {
      productId: '22222222-2222-4222-8222-222222222203',
      sku: 'TG-100',
      name: 'Thala Guli 100g',
      wholesalePrice: 80,
      batchId: '33333333-3333-4333-8333-333333333303',
      batchCode: 'B-20260921',
      expiryStage: 'safe',
      daysLeft: 65,
      qtyOnVan: 50,
    },
  ];

  private sales = new Map<string, SaleResponse>();
  private pendingSyncCount = 0;

  async getRouteShops(query?: string): Promise<PosShopSummary[]> {
    const q = query?.trim().toLowerCase();
    if (!q) return [...this.shops];
    return this.shops.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        (s.locality?.toLowerCase().includes(q) ?? false),
    );
  }

  async getShopById(shopId: string): Promise<PosShopSummary | null> {
    return this.shops.find((s) => s.id === shopId) ?? null;
  }

  async getSellableVanCatalog(query?: string): Promise<PosSellableItem[]> {
    // FEFO sorting: earliest expiry (lowest daysLeft) first
    const sorted = [...this.catalog].sort((a, b) => a.daysLeft - b.daysLeft);
    const q = query?.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.batchCode.toLowerCase().includes(q),
    );
  }

  async saveSale(input: CreateSale, servedByName: string): Promise<SaleResponse> {
    if (input.id) {
      const existing = this.sales.get(input.id);
      if (existing) return existing;
    }

    const shop = await this.getShopById(input.shopId);
    if (!shop) throw new Error('Shop not found');

    const lines = input.lines.map((line, index) => {
      const item = this.catalog.find(
        (c) =>
          c.productId === line.productId &&
          (line.batchId ? c.batchId === line.batchId : c.batchCode === line.batchCode),
      );
      if (!item) throw new Error(`Product ${line.productId} not found in van catalog`);
      if (item.expiryStage === 'blocked') {
        throw new Error(
          `BLOCKED — Batch ${item.batchCode} (${item.name}) is expired and cannot be sold.`,
        );
      }
      const unitCents = toCents(item.wholesalePrice);
      const lineTotalCents = unitCents * line.qty;
      return {
        id: `44444444-4444-4444-8444-${String(Date.now() + index).slice(-12)}`,
        productId: item.productId,
        productSku: item.sku,
        productName: item.name,
        batchId: line.batchId ?? item.batchId,
        batchCode: line.batchCode,
        qty: line.qty,
        unitPrice: fromCents(unitCents),
        unitCost: fromCents(Math.round(unitCents * DEFAULT_ESTIMATED_COST_RATIO)),
        priceType: 'wholesale' as const,
        lineTotal: fromCents(lineTotalCents),
      };
    });

    const returnsCents =
      input.returns.length > 0
        ? input.returns.reduce((s, r) => s + toCents(r.amount), 0)
        : toCents(input.returnsDeducted);

    const totals = calculateSaleTotalsCents({
      lineTotalsCents: lines.map((l) => toCents(l.lineTotal)),
      returnsDeductedCents: returnsCents,
      previousBalanceCents: toCents(shop.outstandingBalance),
      paidAmountCents: toCents(input.paidAmount),
    });

    const soldAt = input.soldAt ?? new Date();
    const dueDate =
      totals.outstandingBalanceCents > 0
        ? new Date(soldAt.getTime() + DEFAULT_ROUTE_CYCLE_DAYS * 24 * 60 * 60 * 1000)
        : null;

    const saleId =
      input.id ?? `55555555-5555-4555-8555-${String(Date.now()).padStart(12, '0').slice(-12)}`;
    const receiptNo =
      input.receiptNo ??
      `INV-${soldAt.getUTCFullYear()}-${String(this.sales.size + 4821).padStart(5, '0')}`;

    const sale: SaleResponse = {
      id: saleId,
      receiptNo,
      shopId: shop.id,
      shopCode: shop.code,
      shopName: shop.name,
      shopLocality: shop.locality,
      shopPhone: shop.phone,
      routeLabel: shop.routeLabel,
      soldAt,
      status: 'completed',
      reversalReason: null,
      reversedAt: null,
      goodsTotal: fromCents(totals.goodsTotalCents),
      returnsDeducted: fromCents(totals.returnsDeductedCents),
      netBill: fromCents(totals.netBillCents),
      previousBalance: fromCents(totals.previousBalanceCents),
      totalDue: fromCents(totals.totalDueCents),
      paidAmount: fromCents(totals.paidAmountCents),
      outstandingBalance: fromCents(totals.outstandingBalanceCents),
      paymentType: totals.paymentType,
      dueDate,
      signatureReceived: false,
      signerName: null,
      signaturePhotoUrl: null,
      signatureRefusedReason: null,
      servedById: '00000000-0000-4000-8000-000000000002',
      servedByName,
      lines,
      returns: input.returns as ReturnDeductionInput[],
    };

    this.sales.set(sale.id, sale);
    shop.outstandingBalance = sale.outstandingBalance;
    if (sale.paidAmount > 0) {
      shop.lastPaidAmount = sale.paidAmount;
      shop.lastPaidDate = soldAt.toISOString().slice(0, 10);
      if (sale.outstandingBalance === 0) shop.overdueDays = 0;
    }
    this.pendingSyncCount += 1;
    return sale;
  }

  async confirmSignature(saleId: string, input: string | ConfirmSignature): Promise<SaleResponse> {
    const sale = this.sales.get(saleId);
    if (!sale) throw new Error('Sale not found');

    const payload: ConfirmSignature = typeof input === 'string' ? { signerName: input } : input;
    const trimmedSigner = payload.signerName?.trim() || null;
    const trimmedRefusal = payload.signatureRefusedReason?.trim() || null;

    const updated: SaleResponse = {
      ...sale,
      signatureReceived: Boolean(trimmedSigner) && !trimmedRefusal,
      signerName: trimmedSigner,
      signaturePhotoUrl: payload.signaturePhotoUrl?.trim() || null,
      signatureRefusedReason: trimmedRefusal,
    };
    this.sales.set(saleId, updated);
    return updated;
  }

  async getSaleById(saleId: string): Promise<SaleResponse | null> {
    return this.sales.get(saleId) ?? null;
  }

  getSyncStatus(): PosSyncStatus {
    return { pending: this.pendingSyncCount, lastSyncedAt: null };
  }
}

let activeRepository: PosBillingRepository = new InMemoryOfflineBillingRepository();

/** Allows M6 to register its SQLite + outbox repository implementation at startup. */
export function setPosBillingRepository(repo: PosBillingRepository): void {
  activeRepository = repo;
}

export function getPosBillingRepository(): PosBillingRepository {
  return activeRepository;
}
