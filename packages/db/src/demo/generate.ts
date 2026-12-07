import {
  dueDateFor,
  fromCents,
  retailPriceCents,
  toCents,
  type StockLocation,
} from '@jogylink/shared';
import type {
  batches,
  creditEntries,
  productStockPolicies,
  productSuppliers,
  purchaseOrderLines,
  purchaseOrderReceipts,
  purchaseOrders,
  routes,
  saleLines,
  sales,
  shops,
  suppliers,
  webOrderLines,
  webOrders,
} from '../schema';
import {
  COURIERS,
  CREDIT_LIMITS,
  CUSTOMER_FIRST_NAMES,
  CUSTOMER_LAST_NAMES,
  DEMO_ROUTES,
  DEMO_SUPPLIERS,
  EXPIRY_SCENARIOS,
  PO_SCENARIOS,
  POLICY_SCENARIOS,
  SHOP_KINDS,
  SHOP_OWNER_NAMES,
  WEB_CITIES,
  type DemoScale,
} from './catalogue';
import { Rng } from './random';

// ---------------------------------------------------------------------------------------------
// Inputs and outputs
// ---------------------------------------------------------------------------------------------

export interface DemoProduct {
  id: string;
  sku: string;
  name: string;
  wholesalePrice: string;
}

export interface DemoContext {
  /** SEED_TODAY: the Colombo date the data is built around, `YYYY-MM-DD`. */
  today: string;
  seed: number;
  scale: DemoScale;
  /** M1's products. Order does not matter: they are sorted by SKU first. */
  products: readonly DemoProduct[];
  ownerId: string;
  workerId: string;
  creditTermDays: number;
  retailMarkup: number | string;
}

/** Where a batch's units sit — inserted through the M4 adapter once `stock_balance` exists. */
export interface StockPlanRow {
  batchId: string;
  productId: string;
  location: StockLocation;
  quantity: number;
}

export interface DemoData {
  routes: Array<typeof routes.$inferInsert>;
  shops: Array<typeof shops.$inferInsert>;
  suppliers: Array<typeof suppliers.$inferInsert>;
  productSuppliers: Array<typeof productSuppliers.$inferInsert>;
  batches: Array<typeof batches.$inferInsert>;
  productStockPolicies: Array<typeof productStockPolicies.$inferInsert>;
  sales: Array<typeof sales.$inferInsert>;
  saleLines: Array<typeof saleLines.$inferInsert>;
  creditEntries: Array<typeof creditEntries.$inferInsert>;
  webOrders: Array<typeof webOrders.$inferInsert>;
  webOrderLines: Array<typeof webOrderLines.$inferInsert>;
  purchaseOrders: Array<typeof purchaseOrders.$inferInsert>;
  purchaseOrderLines: Array<typeof purchaseOrderLines.$inferInsert>;
  purchaseOrderReceipts: Array<typeof purchaseOrderReceipts.$inferInsert>;
  stockPlan: StockPlanRow[];
}

// ---------------------------------------------------------------------------------------------
// Calendar (Colombo days; Sri Lanka has no daylight saving, so always +05:30)
// ---------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** An instant at a Colombo wall-clock time on a day. */
export function colomboAt(day: string, hour: number, minute = 0): Date {
  return new Date(Date.parse(`${day}T00:00:00.000+05:30`) + (hour * 60 + minute) * 60_000);
}

const epochDay = (day: string) => Math.round(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS);
const cycleDayOf = (day: string) => ((epochDay(day) % 14) + 14) % 14;
const money = (cents: number) => fromCents(cents).toFixed(2);
const yymmdd = (day: string) => day.slice(2).replaceAll('-', '');

/**
 * Demand through the year: the Sinhala and Tamil New Year (Avurudu, 13–14 April) is the big
 * sweets season — shops stock up in the first two weeks of April and buy little just after.
 * December is a smaller peak.
 */
export function seasonalFactor(day: string): number {
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  if (month === 4 && date <= 13) return 2.6;
  if (month === 4 && date <= 20) return 0.6;
  if (month === 12 && date >= 15) return 1.4;
  return 1;
}

// ---------------------------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------------------------

interface ProductPlan extends DemoProduct {
  wholesaleCents: number;
  popularity: number;
  shelfLifeDays: number;
  costRatio: number;
  mainSupplier: number;
  otherSupplier: number | null;
}

interface ShopPlan {
  id: string;
  route: number;
  visitOrder: number;
  size: number;
  payer: 'prompt' | 'slow' | 'defaulter';
  /** From this day on a defaulter stops paying. */
  stopsPayingOn: string | null;
  /** Set for closed shops: no visits from this day. */
  closedOn: string | null;
  balanceCents: number;
}

/**
 * Builds the whole demo data set. Pure: the same context always gives the same rows, ids
 * included, because every random choice comes from one seeded stream in a fixed order.
 */
export function generateDemoData(ctx: DemoContext): DemoData {
  const rng = new Rng(ctx.seed);
  const { today } = ctx;
  const data: DemoData = {
    routes: [],
    shops: [],
    suppliers: [],
    productSuppliers: [],
    batches: [],
    productStockPolicies: [],
    sales: [],
    saleLines: [],
    creditEntries: [],
    webOrders: [],
    webOrderLines: [],
    purchaseOrders: [],
    purchaseOrderLines: [],
    purchaseOrderReceipts: [],
    stockPlan: [],
  };

  // --- Routes and suppliers --------------------------------------------------------------
  const routeIds = DEMO_ROUTES.map((r) => {
    const id = rng.uuid();
    data.routes.push({
      id,
      code: r.code,
      name: r.name,
      description: `Every 14 days: ${r.towns.join(', ')}`,
      createdAt: colomboAt(shiftDay(today, -ctx.scale.days - 30), 9),
      updatedAt: colomboAt(shiftDay(today, -ctx.scale.days - 30), 9),
    });
    return id;
  });

  const supplierIds = DEMO_SUPPLIERS.map((s) => {
    const id = rng.uuid();
    data.suppliers.push({
      id,
      code: s.code,
      name: s.name,
      contactPerson: `${rng.pick(SHOP_OWNER_NAMES)} ${rng.pick(CUSTOMER_LAST_NAMES)}`,
      phone: `07${rng.int(10_000_000, 89_999_999)}`,
      deliveryMethod: s.delivery,
      returnTerms: 'Expired or damaged stock credited on the next invoice',
      leadTimeDays: s.leadTimeDays,
      qualityRating: s.quality,
      isActive: s.active,
      createdAt: colomboAt(shiftDay(today, -ctx.scale.days - 60), 9),
      updatedAt: colomboAt(shiftDay(today, -ctx.scale.days - 60), 9),
    });
    return id;
  });
  const activeSuppliers = DEMO_SUPPLIERS.map((s, i) => (s.active ? i : -1)).filter((i) => i >= 0);

  // --- Products: how each one sells and who makes it ---------------------------------------
  const products: ProductPlan[] = [...ctx.products]
    .sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0))
    .map((p) => {
      const mainSupplier = rng.pick(activeSuppliers);
      const other = rng.chance(0.5) ? rng.pick(DEMO_SUPPLIERS.map((_, i) => i)) : null;
      return {
        ...p,
        wholesaleCents: toCents(Number(p.wholesalePrice)),
        popularity: 0.3 + rng.float() * 2.2,
        shelfLifeDays: rng.pick([60, 90, 120, 150, 180]),
        costRatio: 0.62 + rng.float() * 0.16,
        mainSupplier,
        otherSupplier: other === mainSupplier ? null : other,
      };
    });
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const product = (sku: string): ProductPlan => {
    const p = bySku.get(sku);
    if (!p) throw new Error(`The demo seed needs M1's sample product ${sku}`);
    return p;
  };

  // --- Shops --------------------------------------------------------------------------------
  const shopsPlan: ShopPlan[] = [];
  const perRoute = new Array(DEMO_ROUTES.length).fill(0) as number[];
  for (let i = 0; i < ctx.scale.shops; i++) {
    const route = i % DEMO_ROUTES.length;
    perRoute[route]!++;
    const roll = rng.float();
    const payer = roll < 0.8 ? 'prompt' : roll < 0.95 ? 'slow' : 'defaulter';
    const closed = rng.chance(0.02);
    const plan: ShopPlan = {
      id: rng.uuid(),
      route,
      visitOrder: perRoute[route]!,
      size: 0.5 + rng.float() * 1.5,
      payer,
      stopsPayingOn: payer === 'defaulter' ? shiftDay(today, -rng.int(75, 140)) : null,
      closedOn: closed ? shiftDay(today, -rng.int(60, 200)) : null,
      balanceCents: 0,
    };
    shopsPlan.push(plan);
    const town = rng.pick(DEMO_ROUTES[route]!.towns);
    data.shops.push({
      id: plan.id,
      code: `SH-${String(i + 1).padStart(4, '0')}`,
      name: `${rng.pick(SHOP_OWNER_NAMES)} ${rng.pick(SHOP_KINDS)}`,
      phone: `07${rng.int(10_000_000, 89_999_999)}`,
      address: `No. ${rng.int(1, 250)}, Main Street, ${town}`,
      locality: town,
      creditLimit: rng.pick(CREDIT_LIMITS),
      routeId: routeIds[route]!,
      visitOrder: plan.visitOrder,
      isActive: !closed,
      createdAt: colomboAt(shiftDay(today, -ctx.scale.days - 30), 9),
      updatedAt: colomboAt(plan.closedOn ?? shiftDay(today, -ctx.scale.days - 30), 9),
    });
  }

  // --- Batch history: a delivery of every product about every three weeks -----------------
  const firstDay = shiftDay(today, -ctx.scale.days);
  const batchesByProduct = new Map<
    string,
    Array<{ id: string; code: string; day: string; costCents: number }>
  >();
  for (const p of products) {
    const list: Array<{ id: string; code: string; day: string; costCents: number }> = [];
    let day = shiftDay(firstDay, -rng.int(5, 25));
    while (day < today) {
      const supplier =
        p.otherSupplier !== null && rng.chance(0.2) ? p.otherSupplier : p.mainSupplier;
      const costCents = Math.round(p.wholesaleCents * p.costRatio * (0.97 + rng.float() * 0.06));
      const productionDay = shiftDay(day, -rng.int(1, 5));
      const id = rng.uuid();
      const code = `${p.sku}-${yymmdd(day)}`;
      data.batches.push({
        id,
        batchCode: code,
        productId: p.id,
        supplierId: supplierIds[supplier]!,
        qtyReceived: Math.max(40, Math.round(p.popularity * ctx.scale.shops * 1.6)),
        purchasePrice: money(costCents),
        productionDate: productionDay,
        expiryDate: shiftDay(productionDay, p.shelfLifeDays),
        receivedAt: colomboAt(day, 9, 30),
        recordedBy: ctx.ownerId,
        createdAt: colomboAt(day, 9, 30),
        updatedAt: colomboAt(day, 9, 30),
      });
      list.push({ id, code, day, costCents });
      day = shiftDay(day, rng.int(18, 24));
    }
    batchesByProduct.set(p.id, list);
    // The latest delivery is what is on the shelf now.
    const latest = list[list.length - 1];
    if (latest) {
      data.stockPlan.push({
        batchId: latest.id,
        productId: p.id,
        location: 'STORE',
        quantity: Math.max(10, Math.round(p.popularity * ctx.scale.shops * 0.4)),
      });
    }
  }

  // --- Van sales, the credit ledger and cash collected -------------------------------------
  const batchCursor = new Map<string, number>();
  const currentBatch = (p: ProductPlan, day: string) => {
    const list = batchesByProduct.get(p.id)!;
    let i = batchCursor.get(p.id) ?? 0;
    while (i + 1 < list.length && list[i + 1]!.day <= day) i++;
    batchCursor.set(p.id, i);
    return list[i]!;
  };
  const receiptSeq = new Map<string, number>();
  const nextReceiptNo = (day: string) => {
    const year = day.slice(0, 4);
    const n = (receiptSeq.get(year) ?? 0) + 1;
    receiptSeq.set(year, n);
    return `INV-${year}-${String(n).padStart(5, '0')}`;
  };

  for (let d = ctx.scale.days; d >= 1; d--) {
    const day = shiftDay(today, -d);
    const cycleDay = cycleDayOf(day);
    const route = DEMO_ROUTES.findIndex((r) => r.cycleDay === cycleDay);
    if (route < 0) continue;
    const progress = 1 - d / ctx.scale.days;
    const demand = seasonalFactor(day) * (1 + 0.15 * progress);

    for (const shop of shopsPlan) {
      if (shop.route !== route || (shop.closedOn && day >= shop.closedOn)) continue;
      const visitAt = colomboAt(day, 7, shop.visitOrder * 8 + rng.int(0, 6));

      // Cash first: the shop settles (some of) what it owes when the van arrives.
      const pays =
        shop.payer === 'prompt'
          ? rng.chance(0.95)
          : shop.payer === 'slow'
            ? rng.chance(0.85)
            : !shop.stopsPayingOn || day < shop.stopsPayingOn;
      if (pays && shop.balanceCents > 0) {
        // A slow payer settles about 60%, rounded down to whole hundreds of rupees.
        const amount =
          shop.payer === 'slow'
            ? Math.floor((shop.balanceCents * 0.6) / 10_000) * 10_000
            : shop.balanceCents;
        if (amount > 0) {
          shop.balanceCents -= amount;
          data.creditEntries.push({
            id: rng.uuid(),
            shopId: shop.id,
            kind: 'payment',
            amount: money(-amount),
            sourceUuid: rng.uuid(),
            occurredAt: new Date(visitAt.getTime() - 60_000),
            recordedAt: new Date(visitAt.getTime() + 3 * 3_600_000),
            recordedBy: ctx.workerId,
            note: 'Cash collected at visit',
          });
        }
      }

      if (!rng.chance(0.9)) continue; // shop closed or nothing needed today

      const saleId = rng.uuid();
      const count = rng.int(3, 7);
      const picked = rng.sample(products, count, (p) => p.popularity);
      let totalCents = 0;
      for (const p of picked) {
        const qty = Math.min(
          60,
          Math.max(
            1,
            Math.round(p.popularity * shop.size * demand * (0.6 + rng.float() * 0.8) * 4),
          ),
        );
        const batch = currentBatch(p, day);
        const lineCents = p.wholesaleCents * qty;
        totalCents += lineCents;
        data.saleLines.push({
          id: rng.uuid(),
          saleId,
          productId: p.id,
          batchId: batch.id,
          batchCode: batch.code,
          qty,
          unitPrice: money(p.wholesaleCents),
          unitCost: money(batch.costCents),
          priceType: 'wholesale',
          lineTotal: money(lineCents),
        });
      }

      // Stored the way POST /sync stores a van sale (see SyncService): nothing paid on the bill,
      // the whole amount charged to the ledger, cash posted as its own payment.
      const reversed = rng.chance(0.004);
      const receiptNo = nextReceiptNo(businessDayOf(visitAt));
      data.sales.push({
        id: saleId,
        receiptNo,
        shopId: shop.id,
        routeLabel: DEMO_ROUTES[route]!.code,
        soldAt: visitAt,
        status: reversed ? 'reversed' : 'completed',
        reversalReason: reversed
          ? rng.pick([
              'Entered against the wrong shop',
              'Duplicate bill',
              'Goods refused at delivery',
            ])
          : null,
        reversedAt: reversed ? new Date(visitAt.getTime() + 2 * 3_600_000) : null,
        goodsTotal: money(totalCents),
        returnsDeducted: '0.00',
        netBill: money(totalCents),
        previousBalance: '0.00',
        totalDue: money(totalCents),
        paidAmount: '0.00',
        outstandingBalance: money(totalCents),
        paymentType: 'credit',
        dueDate: new Date(visitAt.getTime() + 14 * DAY_MS),
        signatureReceived: false,
        servedBy: ctx.workerId,
        createdAt: visitAt,
      });
      data.creditEntries.push({
        id: rng.uuid(),
        shopId: shop.id,
        kind: 'sale',
        amount: money(totalCents),
        sourceUuid: saleId,
        saleUuid: saleId,
        dueDate: dueDateFor(visitAt, ctx.creditTermDays),
        occurredAt: visitAt,
        recordedAt: new Date(visitAt.getTime() + 3 * 3_600_000),
        recordedBy: ctx.workerId,
        note: null,
      });
      shop.balanceCents += totalCents;
      if (reversed) {
        data.creditEntries.push({
          id: rng.uuid(),
          shopId: shop.id,
          kind: 'adjustment',
          amount: money(-totalCents),
          sourceUuid: rng.uuid(),
          saleUuid: saleId,
          occurredAt: new Date(visitAt.getTime() + 2 * 3_600_000),
          recordedAt: new Date(visitAt.getTime() + 2 * 3_600_000),
          recordedBy: ctx.ownerId,
          note: `Reversal of ${receiptNo}`,
        });
        shop.balanceCents -= totalCents;
      }
    }
  }

  generateWebOrders(ctx, rng, products, data);
  generateScenarios(ctx, rng, product, supplierIds, data);
  // Last, so that adding these rows did not change any id or figure generated above.
  generateProductSuppliers(ctx, rng, products, supplierIds, data);
  return data;
}

/**
 * Who sells what, and on what terms (M2's `product_supplier`): each product's usual supplier is
 * the preferred one, and the occasional second source is a little dearer. The reorder screen
 * groups by these.
 */
function generateProductSuppliers(
  ctx: DemoContext,
  rng: Rng,
  products: ProductPlan[],
  supplierIds: string[],
  data: DemoData,
) {
  const since = colomboAt(shiftDay(ctx.today, -ctx.scale.days - 60), 9);
  for (const p of products) {
    const sources = [p.mainSupplier, p.otherSupplier].filter((i): i is number => i !== null);
    for (const index of sources) {
      const preferred = index === p.mainSupplier;
      const cents = Math.round(p.wholesaleCents * p.costRatio * (preferred ? 1 : 1.04));
      data.productSuppliers.push({
        id: rng.uuid(),
        productId: p.id,
        supplierId: supplierIds[index]!,
        agreedPrice: money(cents),
        leadTimeDays: DEMO_SUPPLIERS[index]!.leadTimeDays,
        moq: null,
        isPreferred: preferred,
        createdAt: since,
        updatedAt: since,
      });
    }
  }
}

function businessDayOf(instant: Date): string {
  return new Date(instant.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------
// Website orders
// ---------------------------------------------------------------------------------------------

function generateWebOrders(ctx: DemoContext, rng: Rng, products: ProductPlan[], data: DemoData) {
  const { today } = ctx;
  const seq = new Map<string, number>();
  for (let d = ctx.scale.webDays; d >= 0; d--) {
    const day = shiftDay(today, -d);
    const expected = 1.2 * seasonalFactor(day);
    let count = Math.floor(expected * (0.4 + rng.float() * 1.2));
    if (rng.chance(expected % 1)) count++;

    for (let n = 0; n < count; n++) {
      const createdAt = colomboAt(day, rng.int(7, 22), rng.int(0, 59));
      const id = rng.uuid();
      const year = day.slice(0, 4);
      const number = (seq.get(year) ?? 0) + 1;
      seq.set(year, number);

      let subtotalCents = 0;
      for (const p of rng.sample(products, rng.int(1, 4), (x) => x.popularity)) {
        const quantity = rng.int(1, 4);
        const unitCents = retailPriceCents(p.wholesaleCents, ctx.retailMarkup);
        subtotalCents += unitCents * quantity;
        data.webOrderLines.push({
          id: rng.uuid(),
          webOrderId: id,
          productId: p.id,
          productName: p.name,
          quantity,
          unitPrice: money(unitCents),
          lineTotal: money(unitCents * quantity),
        });
      }
      const deliveryCents = subtotalCents >= 500_000 ? 0 : 35_000;

      const age = d;
      const roll = rng.float();
      const status =
        age <= 1
          ? rng.pick(['new', 'confirmed'] as const)
          : age <= 3
            ? rng.pick(['confirmed', 'packed', 'handed_to_courier'] as const)
            : age <= 7
              ? rng.pick(['in_transit', 'delivered', 'delivered'] as const)
              : roll < 0.85
                ? 'delivered'
                : roll < 0.91
                  ? 'cancelled'
                  : roll < 0.95
                    ? 'delivery_failed'
                    : 'returned';
      const method = rng.chance(0.4) ? 'card' : 'cod';
      const dispatched = [
        'handed_to_courier',
        'in_transit',
        'delivered',
        'delivery_failed',
        'returned',
      ].includes(status);
      const paymentStatus =
        method === 'card'
          ? status === 'new'
            ? 'pending'
            : status === 'cancelled' || status === 'returned'
              ? 'refunded'
              : status === 'delivery_failed'
                ? 'refund_pending'
                : 'settled'
          : status === 'delivered'
            ? age > 14
              ? 'remitted'
              : 'collected'
            : 'awaiting_collection';

      data.webOrders.push({
        id,
        orderNumber: `WO-${year}-${String(number).padStart(5, '0')}`,
        trackingToken: rng.hex(48),
        status,
        statusReason:
          status === 'cancelled'
            ? rng.pick(['Customer changed their mind', 'Duplicate order'])
            : status === 'delivery_failed'
              ? 'Customer not reachable at the address'
              : null,
        customerName: `${rng.pick(CUSTOMER_FIRST_NAMES)} ${rng.pick(CUSTOMER_LAST_NAMES)}`,
        phone: `07${rng.int(10_000_000, 89_999_999)}`,
        email: rng.chance(0.5) ? `customer${number}@example.com` : null,
        addressLine: `No. ${rng.int(1, 300)}, Temple Road`,
        city: rng.pick(WEB_CITIES),
        paymentMethod: method,
        paymentStatus,
        subtotal: money(subtotalCents),
        deliveryCharge: money(deliveryCents),
        total: money(subtotalCents + deliveryCents),
        courierName: dispatched ? rng.pick(COURIERS) : null,
        trackingNumber: dispatched ? `IE${rng.int(10_000_000, 99_999_999)}` : null,
        createdAt,
        updatedAt: createdAt,
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Named scenarios: expiry boundaries, product policies, purchase orders
// ---------------------------------------------------------------------------------------------

function generateScenarios(
  ctx: DemoContext,
  rng: Rng,
  product: (sku: string) => ProductPlan,
  supplierIds: string[],
  data: DemoData,
) {
  const { today } = ctx;

  for (const s of EXPIRY_SCENARIOS) {
    const p = product(s.sku);
    const expiry = shiftDay(today, s.daysToExpiry);
    // Made no later than three days ago, received two days after it was made.
    const fullLife = shiftDay(expiry, -p.shelfLifeDays);
    const latest = shiftDay(today, -3);
    const production = fullLife < latest ? fullLife : latest;
    const received = shiftDay(production, 2);
    const id = rng.uuid();
    const quantity = Object.values(s.stock).reduce((sum, q) => sum + (q ?? 0), 0);
    data.batches.push({
      id,
      batchCode: `${p.sku}-${yymmdd(expiry)}-${s.key}`,
      productId: p.id,
      supplierId: supplierIds[p.mainSupplier]!,
      qtyReceived: Math.max(quantity, 1),
      purchasePrice: money(Math.round(p.wholesaleCents * p.costRatio)),
      productionDate: production,
      expiryDate: expiry,
      held: s.held ?? false,
      notes: `Demo scenario: ${s.label}`,
      receivedAt: colomboAt(received, 10),
      recordedBy: ctx.ownerId,
      createdAt: colomboAt(received, 10),
      updatedAt: colomboAt(received, 10),
    });
    for (const [location, qty] of Object.entries(s.stock) as Array<[StockLocation, number]>) {
      data.stockPlan.push({ batchId: id, productId: p.id, location, quantity: qty });
    }
  }

  for (const s of POLICY_SCENARIOS) {
    data.productStockPolicies.push({
      productId: product(s.sku).id,
      reorderLevel: s.reorderLevel ?? null,
      safetyStock: s.safetyStock ?? 0,
      greenMinDays: s.expiry?.green ?? null,
      yellowMinDays: s.expiry?.yellow ?? null,
      orangeMinDays: s.expiry?.orange ?? null,
      updatedAt: colomboAt(shiftDay(today, -30), 9),
      updatedBy: ctx.ownerId,
    });
  }

  const poSeq = new Map<string, number>();
  for (const s of [...PO_SCENARIOS].sort((a, b) => a.createdDay - b.createdDay)) {
    const p = product(s.sku);
    const createdDay = shiftDay(today, s.createdDay);
    const year = createdDay.slice(0, 4);
    const number = (poSeq.get(year) ?? 0) + 1;
    poSeq.set(year, number);

    const poId = rng.uuid();
    const lineId = rng.uuid();
    const supplierId = supplierIds[p.mainSupplier]!;
    const priceCents = Math.round(p.wholesaleCents * p.costRatio);
    const called = s.call && s.call.outcome !== 'cannot_supply';
    const received = (s.receipts ?? []).reduce((sum, r) => sum + r.qty, 0);
    const lastEventDay = [
      s.createdDay,
      s.call?.day,
      ...(s.receipts ?? []).map((r) => r.day),
      s.closedDay,
      s.cancelled?.day,
    ]
      .filter((d): d is number => d !== undefined)
      .reduce((a, b) => Math.max(a, b));

    const status =
      s.cancelled || s.call?.outcome === 'cannot_supply'
        ? 'cancelled'
        : s.closedDay !== undefined
          ? 'closed'
          : received >= s.qty
            ? 'received'
            : received > 0
              ? 'partially_received'
              : s.call
                ? 'confirmed'
                : 'draft';

    data.purchaseOrders.push({
      id: poId,
      poNumber: `PO-${year}-${String(number).padStart(5, '0')}`,
      supplierId,
      status,
      callLoggedAt: s.call ? colomboAt(shiftDay(today, s.call.day), 11) : null,
      callOutcome: s.call?.outcome ?? null,
      callNotes: s.call?.notes ?? null,
      agreedTerms: called ? '30 days credit' : null,
      expectedDate:
        called && s.call?.expectedDay !== undefined ? shiftDay(today, s.call.expectedDay) : null,
      cancelledReason:
        s.cancelled?.reason ??
        (s.call?.outcome === 'cannot_supply' ? 'Supplier cannot supply' : null),
      createdBy: ctx.ownerId,
      createdAt: colomboAt(createdDay, 10),
      updatedAt: colomboAt(shiftDay(today, lastEventDay), 12),
    });
    data.purchaseOrderLines.push({
      id: lineId,
      poId,
      productId: p.id,
      orderedQty: s.qty,
      receivedQty: received,
      agreedUnitPrice: called ? money(priceCents) : null,
      status:
        status === 'cancelled'
          ? 'cancelled'
          : received === 0
            ? 'open'
            : received >= s.qty
              ? 'received'
              : 'partial',
    });

    let runningReceived = 0;
    for (const r of s.receipts ?? []) {
      const day = shiftDay(today, r.day);
      const batchId = rng.uuid();
      data.batches.push({
        id: batchId,
        batchCode: `${p.sku}-${yymmdd(day)}-PO`,
        productId: p.id,
        supplierId,
        qtyReceived: r.qty,
        purchasePrice: money(priceCents),
        productionDate: shiftDay(day, -2),
        expiryDate: shiftDay(day, p.shelfLifeDays - 2),
        notes: `Received against PO-${year}-${String(number).padStart(5, '0')}`,
        receivedAt: colomboAt(day, 9, 30),
        recordedBy: ctx.ownerId,
        createdAt: colomboAt(day, 9, 30),
        updatedAt: colomboAt(day, 9, 30),
      });
      const before = runningReceived;
      runningReceived += r.qty;
      data.purchaseOrderReceipts.push({
        id: rng.uuid(),
        poLineId: lineId,
        batchId,
        qty: r.qty,
        overReceivedQty: Math.max(0, runningReceived - s.qty) - Math.max(0, before - s.qty),
        receivedAt: colomboAt(day, 9, 30),
        recordedBy: ctx.ownerId,
      });
      data.stockPlan.push({ batchId, productId: p.id, location: 'STORE', quantity: r.qty });
    }
  }
}
