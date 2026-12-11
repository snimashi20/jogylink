import { count, eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { businessDay, DEFAULT_RETAIL_MARKUP, SETTING_DEFINITIONS } from '@jogylink/shared';
import {
  batches,
  creditEntries,
  productStockPolicies,
  productSuppliers,
  products,
  purchaseOrderLines,
  purchaseOrderReceipts,
  purchaseOrders,
  routes,
  saleLines,
  sales,
  settings,
  shops,
  suppliers,
  users,
  webOrderLines,
  webOrders,
} from '../schema';
import { seed, type SeedOptions } from '../seed';
import { DEMO_SEED, FULL_SCALE, type DemoScale } from './catalogue';
import { generateDemoData, type DemoData } from './generate';
import { loadDemoStock } from './m4';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<PgQueryResultHKT, any>;

export interface DemoSeedOptions extends SeedOptions {
  /** SEED_TODAY, `YYYY-MM-DD`. Defaults to today in Colombo. */
  today?: string;
  /** Wipe the demo tables first. Without it, a database that already has demo data is refused. */
  reset?: boolean;
  /** Smaller numbers for tests; the team's shared data is FULL_SCALE. */
  scale?: DemoScale;
  seed?: number;
}

export interface DemoSeedSummary {
  today: string;
  seed: number;
  counts: Record<string, number>;
  /** Batch-location rows waiting for M4's `stock_balance` table. */
  stockPlanned: number;
  stockLoaded: number;
}

/**
 * Every table the demo seed writes, plus everything that points at them (TRUNCATE … CASCADE also
 * clears M7's returns and claims and M6's PayHere notifications, which reference shops and web
 * orders). M1's users, settings and products are never touched.
 */
const RESET_SQL = sql`truncate
  stock_alert, purchase_order_receipt, purchase_order_line, purchase_order,
  credit_entry, sale_line, sale, web_order_line, web_order,
  product_stock_policy, product_supplier, batch, supplier, shop, route
  cascade`;

export class DemoDataPresentError extends Error {
  constructor() {
    super(
      'This database already has demo data (shops or suppliers exist). Run with --reset to wipe ' +
        'and rebuild it, or use an empty database.',
    );
  }
}

/**
 * The team's shared demo data (M3 owns it): routes, shops, suppliers, batches at every expiry
 * boundary, ~400 days of van sales with the credit ledger, website orders, purchase orders in
 * every status. Runs M1's `seed()` first, unchanged. One transaction: it all lands or none does.
 */
export async function seedDemo(db: Db, options: DemoSeedOptions): Promise<DemoSeedSummary> {
  const today = options.today ?? businessDay(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(Date.parse(today))) {
    throw new RangeError(`SEED_TODAY must be a date like 2027-03-10 (got "${today}")`);
  }
  const seedNumber = options.seed ?? DEMO_SEED;

  await seed(db, options);

  return db.transaction(async (tx) => {
    if (options.reset) {
      await tx.execute(RESET_SQL);
    } else {
      const [[shopCount], [supplierCount]] = await Promise.all([
        tx.select({ n: count() }).from(shops),
        tx.select({ n: count() }).from(suppliers),
      ]);
      if (Number(shopCount?.n) > 0 || Number(supplierCount?.n) > 0) {
        throw new DemoDataPresentError();
      }
    }

    const [productRows, [owner], [worker], termRow, markupRow] = await Promise.all([
      tx
        .select({
          id: products.id,
          sku: products.sku,
          name: products.name,
          wholesalePrice: products.wholesalePrice,
        })
        .from(products),
      tx.select({ id: users.id }).from(users).where(eq(users.username, 'owner')),
      tx.select({ id: users.id }).from(users).where(eq(users.username, 'worker')),
      tx
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, 'credit_term_days')),
      tx.select({ value: settings.value }).from(settings).where(eq(settings.key, 'retail_markup')),
    ]);
    if (!owner || !worker) throw new Error('The demo seed needs M1\'s "owner" and "worker" users');

    const data = generateDemoData({
      today,
      seed: seedNumber,
      scale: options.scale ?? FULL_SCALE,
      products: productRows,
      ownerId: owner.id,
      workerId: worker.id,
      creditTermDays: Number(termRow[0]?.value ?? SETTING_DEFINITIONS.credit_term_days.default),
      retailMarkup: (markupRow[0]?.value as number | string | undefined) ?? DEFAULT_RETAIL_MARKUP,
    });

    // Parents before children.
    await insertAll(tx, routes, data.routes);
    await insertAll(tx, shops, data.shops);
    await insertAll(tx, suppliers, data.suppliers);
    await insertAll(tx, productSuppliers, data.productSuppliers);
    await insertAll(tx, batches, data.batches);
    await insertAll(tx, productStockPolicies, data.productStockPolicies);
    await insertAll(tx, sales, data.sales);
    await insertAll(tx, saleLines, data.saleLines);
    await insertAll(tx, creditEntries, data.creditEntries);
    await insertAll(tx, webOrders, data.webOrders);
    await insertAll(tx, webOrderLines, data.webOrderLines);
    await insertAll(tx, purchaseOrders, data.purchaseOrders);
    await insertAll(tx, purchaseOrderLines, data.purchaseOrderLines);
    await insertAll(tx, purchaseOrderReceipts, data.purchaseOrderReceipts);
    const stock = await loadDemoStock(tx, data.stockPlan);

    return {
      today,
      seed: seedNumber,
      counts: countsOf(data),
      stockPlanned: stock.planned,
      stockLoaded: stock.loaded,
    };
  });
}

export function countsOf(data: DemoData): Record<string, number> {
  const { stockPlan: _stockPlan, ...tables } = data;
  return Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.length]));
}

/** Inserts in chunks, well under PostgreSQL's 65,535-parameter limit per statement. */
async function insertAll<T extends Record<string, unknown>>(
  tx: Pick<Db, 'insert'>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  rows: readonly T[],
  chunk = 1000,
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunk) {
    await tx.insert(table).values(rows.slice(i, i + chunk) as T[]);
  }
}
