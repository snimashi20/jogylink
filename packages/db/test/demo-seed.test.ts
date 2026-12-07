import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { PO_STATUSES, STOCK_LOCATIONS } from '@jogylink/shared';
import {
  DemoDataPresentError,
  EXPIRY_SCENARIOS,
  FULL_SCALE,
  generateDemoData,
  SAMPLE_PRODUCTS,
  seedDemo,
  type DemoContext,
} from '../src';

const TODAY = '2027-03-10';
const SEED_OPTIONS = { ownerPassword: 'owner-pw', workerPassword: 'worker-pw', bcryptRounds: 4 };

/** M1's products with fixed ids, so the pure generator can be compared run to run. */
const fixedProducts = SAMPLE_PRODUCTS.map((p, i) => ({
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  sku: p.sku,
  name: p.name,
  wholesalePrice: p.wholesale.toFixed(2),
}));

const context = (overrides: Partial<DemoContext> = {}): DemoContext => ({
  today: TODAY,
  seed: 3901,
  scale: { shops: 24, days: 60, webDays: 20 },
  products: fixedProducts,
  ownerId: '00000000-0000-4000-8000-0000000000aa',
  workerId: '00000000-0000-4000-8000-0000000000bb',
  creditTermDays: 30,
  retailMarkup: '1.10',
  ...overrides,
});

describe('generateDemoData (pure)', () => {
  it('gives exactly the same rows, ids included, every time', () => {
    expect(generateDemoData(context())).toEqual(generateDemoData(context()));
  });

  it('does not depend on the order M1 returns the products in', () => {
    const reversed = context({ products: [...fixedProducts].reverse() });
    expect(generateDemoData(reversed)).toEqual(generateDemoData(context()));
  });

  it('a different seed or date gives different data', () => {
    const base = generateDemoData(context());
    expect(generateDemoData(context({ seed: 3902 })).sales).not.toEqual(base.sales);
    expect(generateDemoData(context({ today: '2027-03-11' })).sales).not.toEqual(base.sales);
  });

  it('plans stock in all five locations', () => {
    const locations = new Set(generateDemoData(context()).stockPlan.map((r) => r.location));
    expect([...locations].sort()).toEqual([...STOCK_LOCATIONS].sort());
  });

  it('refuses to run without a product a scenario needs', () => {
    const withoutKd = fixedProducts.filter((p) => p.sku !== 'KD-250');
    expect(() => generateDemoData(context({ products: withoutKd }))).toThrow(/KD-250/);
  });
});

// =============================================================================================

describe('seedDemo on a real database (full scale)', () => {
  const db = drizzle(new PGlite());
  const rows = async <T>(query: ReturnType<typeof sql>) => (await db.execute(query)).rows as T[];

  /** One hash per demo table, over every column of every row, in id order. */
  async function fingerprint(): Promise<Record<string, string>> {
    const tables = [
      'route',
      'shop',
      'supplier',
      'product_supplier',
      'batch',
      'product_stock_policy',
      'sale',
      'sale_line',
      'credit_entry',
      'web_order',
      'web_order_line',
      'purchase_order',
      'purchase_order_line',
      'purchase_order_receipt',
    ];
    const out: Record<string, string> = {};
    for (const table of tables) {
      const [r] = await rows<{ h: string }>(
        sql.raw(
          `select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h from ${table} t`,
        ),
      );
      out[table] = r!.h;
    }
    return out;
  }

  let first: Record<string, string>;

  beforeAll(async () => {
    await migrate(db, {
      migrationsFolder: path.resolve(__dirname, '../../../database/migrations'),
    });
    await seedDemo(db, { ...SEED_OPTIONS, today: TODAY });
    first = await fingerprint();
  }, 180_000);

  it('fills every table the team needs at full scale', async () => {
    const [c] = await rows<Record<string, string>>(sql`select
      (select count(*) from route) routes, (select count(*) from shop) shops,
      (select count(*) from supplier) suppliers, (select count(*) from sale) sales,
      (select count(*) from web_order) web_orders, (select count(*) from purchase_order) pos`);
    expect(Number(c!.routes)).toBe(6);
    expect(Number(c!.shops)).toBe(FULL_SCALE.shops);
    expect(Number(c!.suppliers)).toBe(6);
    expect(Number(c!.sales)).toBeGreaterThan(5000);
    expect(Number(c!.web_orders)).toBeGreaterThan(100);
    expect(Number(c!.pos)).toBeGreaterThan(0);
  });

  it('refuses to run again without --reset', async () => {
    await expect(seedDemo(db, { ...SEED_OPTIONS, today: TODAY })).rejects.toBeInstanceOf(
      DemoDataPresentError,
    );
  });

  it('--reset rebuilds exactly the same data', async () => {
    await seedDemo(db, { ...SEED_OPTIONS, today: TODAY, reset: true });
    expect(await fingerprint()).toEqual(first);
  }, 180_000);

  it('M1 data is left as it was: two users, all products, settings', async () => {
    const [c] = await rows<Record<string, string>>(sql`select
      (select count(*) from "user") users, (select count(*) from product) products`);
    expect(Number(c!.users)).toBe(2);
    expect(Number(c!.products)).toBe(SAMPLE_PRODUCTS.length);
  });

  it('has a batch at every expiry boundary, a FEFO tie and a held batch', async () => {
    const found = await rows<{ code: string; days: number; held: boolean }>(sql`
      select batch_code as code, (expiry_date - ${TODAY}::date) as days, held
      from batch where batch_code ~ '-(S|TA|TB)$' order by batch_code`);
    expect(found).toHaveLength(EXPIRY_SCENARIOS.length);
    expect(found.map((b) => b.days).sort((a, b) => a - b)).toEqual(
      EXPIRY_SCENARIOS.map((s) => s.daysToExpiry).sort((a, b) => a - b),
    );
    for (const d of [120, 46, 45, 22, 21, 8, 7, 1, 0, -1, -5]) {
      expect(found.some((b) => b.days === d)).toBe(true);
    }
    expect(found.filter((b) => b.code.startsWith('WT-200')).map((b) => b.days)).toEqual([30, 30]);
    expect(found.filter((b) => b.held).map((b) => b.code)).toEqual([
      expect.stringMatching(/^BB-300-/),
    ]);
  });

  it('has purchase orders in every status, including a supplier that cannot supply', async () => {
    const found = await rows<{ status: string; call_outcome: string | null }>(
      sql`select status, call_outcome from purchase_order`,
    );
    expect(new Set(found.map((p) => p.status))).toEqual(new Set(PO_STATUSES));
    expect(found.some((p) => p.call_outcome === 'cannot_supply')).toBe(true);
    const [over] = await rows<{ n: string }>(
      sql`select coalesce(sum(over_received_qty), 0) n from purchase_order_receipt`,
    );
    expect(Number(over!.n)).toBe(5);
  });

  it('gives every product one preferred, active supplier for the reorder screen', async () => {
    const [c] = await rows<{ products: string; preferred: string; others: string }>(sql`select
      (select count(*) from product) products,
      (select count(*) from product_supplier ps join supplier s on s.id = ps.supplier_id
        where ps.is_preferred and s.is_active) preferred,
      (select count(*) from product_supplier where not is_preferred) others`);
    expect(Number(c!.preferred)).toBe(Number(c!.products));
    expect(Number(c!.others)).toBeGreaterThan(0);
  });

  it('every completed sale is charged to the ledger exactly once, for its total', async () => {
    const [mismatch] = await rows<{ n: string }>(sql`
      select count(*) n from sale s
      left join credit_entry c on c.source_uuid = s.id::text and c.kind = 'sale'
      where c.id is null or c.amount <> s.net_bill`);
    expect(Number(mismatch!.n)).toBe(0);
    const [lines] = await rows<{ n: string }>(sql`
      select count(*) n from sale s
      where s.goods_total <> (select sum(line_total) from sale_line l where l.sale_id = s.id)`);
    expect(Number(lines!.n)).toBe(0);
  });

  it('no shop ever owes a negative amount, and some shops are overdue', async () => {
    const balances = await rows<{ balance: string }>(
      sql`select sum(amount) balance from credit_entry group by shop_id`,
    );
    expect(balances.every((b) => Number(b.balance) >= 0)).toBe(true);
    const [overdue] = await rows<{ n: string }>(sql`
      select count(distinct shop_id) n from credit_entry
      where kind = 'sale' and due_date < ${TODAY}::date - 60
        and shop_id in (select shop_id from credit_entry group by shop_id having sum(amount) > 0)`);
    expect(Number(overdue!.n)).toBeGreaterThan(0);
  });

  it('shows the Avurudu peak: early April sells far more than March', async () => {
    const perDay = async (from: string, to: string) => {
      const [r] = await rows<{ units: string; days: string }>(sql`
        select sum(l.qty) units,
               count(distinct (s.sold_at at time zone 'Asia/Colombo')::date) days
        from sale s join sale_line l on l.sale_id = s.id
        where s.status = 'completed'
          and (s.sold_at at time zone 'Asia/Colombo')::date between ${from}::date and ${to}::date`);
      return Number(r!.units) / Number(r!.days);
    };
    const march = await perDay('2026-03-01', '2026-03-31');
    const avurudu = await perDay('2026-04-01', '2026-04-13');
    expect(avurudu).toBeGreaterThan(march * 1.8);
  });

  it('uses only valid receipt, order and PO numbers', async () => {
    const [bad] = await rows<{ n: string }>(sql`
      select (select count(*) from sale where receipt_no !~ '^INV-[0-9]{4}-[0-9]{5}$')
           + (select count(*) from purchase_order where po_number !~ '^PO-[0-9]{4}-[0-9]{5}$') n`);
    expect(Number(bad!.n)).toBe(0);
  });
});
