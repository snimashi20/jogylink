import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPIRY_POLICY,
  loadingPriorities,
  pickFefo,
  resolveExpiryPolicy,
  validateBatchChoice,
  type BatchAvailability,
  type FefoContext,
  type StockLocation,
} from '../src';

const TODAY = '2026-12-05';

function inDays(days: number): string {
  const d = new Date(`${TODAY}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const ctx: FefoContext = {
  today: TODAY,
  policyFor: () => DEFAULT_EXPIRY_POLICY,
  web: { transitDays: 3, minCustomerUseDays: 50 },
};

function batch(
  batchId: string,
  days: number,
  available: number,
  location: StockLocation = 'LORRY',
  extra: Partial<BatchAvailability> = {},
): BatchAvailability {
  return {
    batchId,
    productId: 'kalu-dodol',
    expiryDate: inDays(days),
    location,
    available,
    held: false,
    ...extra,
  };
}

const sale = (qty: number) => ({ productId: 'kalu-dodol', qty, channel: 'pos_sale' as const });

describe('pickFefo — order and splitting', () => {
  it('picks the earliest-expiring batch first', () => {
    const result = pickFefo([batch('b-late', 90, 50), batch('b-early', 30, 50)], sale(10), ctx);
    expect(result.allocations).toEqual([
      { batchId: 'b-early', qty: 10, expiryDate: inDays(30), stage: 'watch', daysRemaining: 30 },
    ]);
    expect(result.shortfall).toBe(0);
  });

  it('splits across batches when the earliest is not enough', () => {
    const result = pickFefo(
      [batch('b3', 120, 100), batch('b1', 10, 4), batch('b2', 60, 10)],
      sale(20),
      ctx,
    );
    expect(result.allocations.map((a) => [a.batchId, a.qty])).toEqual([
      ['b1', 4],
      ['b2', 10],
      ['b3', 6],
    ]);
    expect(result.shortfall).toBe(0);
  });

  it('reports a shortfall and never over-allocates', () => {
    const batches = [batch('b1', 30, 3), batch('b2', 60, 2)];
    const result = pickFefo(batches, sale(10), ctx);
    expect(result.allocations.map((a) => [a.batchId, a.qty])).toEqual([
      ['b1', 3],
      ['b2', 2],
    ]);
    expect(result.shortfall).toBe(5);
    for (const a of result.allocations) {
      const source = batches.find((b) => b.batchId === a.batchId)!;
      expect(a.qty).toBeGreaterThan(0);
      expect(a.qty).toBeLessThanOrEqual(source.available);
    }
  });

  it('breaks a tie on expiry date with the lower batch id', () => {
    const result = pickFefo([batch('B-0002', 30, 5), batch('B-0001', 30, 5)], sale(7), ctx);
    expect(result.allocations.map((a) => [a.batchId, a.qty])).toEqual([
      ['B-0001', 5],
      ['B-0002', 2],
    ]);
  });

  it('allocates nothing (all shortfall) when there is no eligible stock', () => {
    expect(pickFefo([], sale(4), ctx)).toEqual({ allocations: [], shortfall: 4 });
  });

  it('ignores other products', () => {
    const other = { ...batch('other', 10, 50), productId: 'aluwa' };
    const result = pickFefo([other, batch('mine', 60, 50)], sale(5), ctx);
    expect(result.allocations.map((a) => a.batchId)).toEqual(['mine']);
  });

  it('carries the batch code through for the worker to match against the label', () => {
    const result = pickFefo(
      [batch('b1', 30, 5, 'LORRY', { batchCode: 'B-20260815' })],
      sale(1),
      ctx,
    );
    expect(result.allocations[0]?.batchCode).toBe('B-20260815');
  });

  it('refuses a non-positive or fractional request', () => {
    expect(() => pickFefo([batch('b1', 30, 5)], sale(0), ctx)).toThrow(RangeError);
    expect(() => pickFefo([batch('b1', 30, 5)], sale(1.5), ctx)).toThrow(RangeError);
  });

  it('refuses a negative available quantity rather than guessing', () => {
    expect(() => pickFefo([batch('b1', 30, -1)], sale(1), ctx)).toThrow(RangeError);
  });
});

describe('pickFefo — exclusions', () => {
  it('excludes blocked (7 days or fewer, expired), held and zero-available batches', () => {
    const result = pickFefo(
      [
        batch('expired', -5, 50),
        batch('near', 7, 50),
        batch('held', 20, 50, 'LORRY', { held: true }),
        batch('empty', 15, 0),
        batch('ok', 21, 50),
      ],
      sale(5),
      ctx,
    );
    expect(result.allocations.map((a) => a.batchId)).toEqual(['ok']);
    expect(result.allocations[0]?.stage).toBe('act_now');
  });

  it('only picks from the channel location (POS sale → LORRY)', () => {
    const result = pickFefo(
      [batch('store', 10, 50, 'STORE'), batch('lorry', 60, 50)],
      sale(5),
      ctx,
    );
    expect(result.allocations.map((a) => a.batchId)).toEqual(['lorry']);
  });

  it('never picks from quarantine or disposed stock', () => {
    const result = pickFefo(
      [
        batch('q', 100, 50, 'QUARANTINE'),
        batch('lq', 100, 50, 'LORRY-QUARANTINE'),
        batch('d', 100, 50, 'DISPOSED'),
      ],
      { productId: 'kalu-dodol', qty: 5, channel: 'lorry_loading' },
      ctx,
    );
    expect(result).toEqual({ allocations: [], shortfall: 5 });
  });

  it('lorry loading takes from the STORE', () => {
    const result = pickFefo(
      [batch('lorry', 10, 50, 'LORRY'), batch('store', 30, 50, 'STORE')],
      { productId: 'kalu-dodol', qty: 5, channel: 'lorry_loading' },
      ctx,
    );
    expect(result.allocations.map((a) => a.batchId)).toEqual(['store']);
  });

  it('WEB takes only STORE stock that is safe and passes the freshness rule', () => {
    const result = pickFefo(
      [
        batch('lorry-fresh', 100, 50, 'LORRY'),
        batch('watch', 40, 50, 'STORE'),
        batch('safe-but-short', 50, 50, 'STORE'), // safe (≥46) but < 3 + 50 days
        batch('fresh-late', 120, 50, 'STORE'),
        batch('fresh', 60, 50, 'STORE'),
      ],
      { productId: 'kalu-dodol', qty: 60, channel: 'web' },
      ctx,
    );
    expect(result.allocations.map((a) => [a.batchId, a.qty])).toEqual([
      ['fresh', 50],
      ['fresh-late', 10],
    ]);
  });

  it('uses the per-product policy', () => {
    const shortLife = resolveExpiryPolicy(DEFAULT_EXPIRY_POLICY, {
      greenMinDays: 20,
      yellowMinDays: 10,
      orangeMinDays: 3,
    });
    const result = pickFefo([batch('b1', 5, 10)], sale(1), { ...ctx, policyFor: () => shortLife });
    // 5 days is blocked by default but act_now for this product.
    expect(result.allocations[0]?.stage).toBe('act_now');
  });
});

describe('validateBatchChoice', () => {
  const batches = [
    batch('early', 25, 10),
    batch('late', 90, 10),
    batch('expired', -1, 10),
    batch('near', 3, 10),
    batch('held', 60, 10, 'LORRY', { held: true }),
    batch('store-short', 50, 10, 'STORE'),
  ];
  const choose = (batchId: string, qty = 1, channel: 'pos_sale' | 'web' = 'pos_sale') =>
    validateBatchChoice(batches, { productId: 'kalu-dodol', batchId, qty, channel }, ctx);

  it('accepts the FEFO batch', () => {
    expect(choose('early')).toEqual({
      ok: true,
      stage: 'watch',
      daysRemaining: 25,
      fefoCompliant: true,
      earliestBatchId: 'early',
    });
  });

  it('accepts a later batch the worker actually holds, but says it is not FEFO', () => {
    expect(choose('late')).toMatchObject({
      ok: true,
      fefoCompliant: false,
      earliestBatchId: 'early',
    });
  });

  it('rejects an expired batch', () => {
    expect(choose('expired')).toMatchObject({ ok: false, reason: 'blocked' });
  });

  it('rejects a near-expiry (blocked) batch and says how many days it has', () => {
    const result = choose('near');
    expect(result).toMatchObject({ ok: false, reason: 'blocked' });
    expect(!result.ok && result.message).toContain('3 days left');
  });

  it('rejects a held batch', () => {
    expect(choose('held')).toMatchObject({ ok: false, reason: 'held' });
  });

  it('rejects more than is available', () => {
    expect(choose('early', 11)).toMatchObject({ ok: false, reason: 'insufficient_quantity' });
    expect(choose('early', 10)).toMatchObject({ ok: true });
  });

  it('rejects a zero or fractional quantity', () => {
    expect(choose('early', 0)).toMatchObject({ ok: false, reason: 'invalid_quantity' });
    expect(choose('early', 0.5)).toMatchObject({ ok: false, reason: 'invalid_quantity' });
  });

  it('rejects a batch that is not in the channel location', () => {
    expect(choose('store-short')).toMatchObject({ ok: false, reason: 'batch_not_found' });
  });

  it('rejects a batch of another product', () => {
    expect(
      validateBatchChoice(
        batches,
        { productId: 'aluwa', batchId: 'early', qty: 1, channel: 'pos_sale' },
        ctx,
      ),
    ).toMatchObject({ ok: false, reason: 'wrong_product' });
  });

  it('rejects a STORE batch that fails the website freshness rule', () => {
    expect(choose('store-short', 1, 'web')).toMatchObject({
      ok: false,
      reason: 'not_web_eligible',
    });
  });
});

describe('loadingPriorities (for M4 lorry loading)', () => {
  it('lists STORE batches in FEFO order, marks watch stock "sell first" and blocks the unloadable', () => {
    const list = loadingPriorities(
      [
        batch('safe', 80, 10, 'STORE'),
        batch('watch', 30, 10, 'STORE'),
        batch('act', 15, 10, 'STORE'),
        batch('blocked', 2, 10, 'STORE'),
        batch('held', 60, 10, 'STORE', { held: true }),
        batch('on-lorry', 30, 10, 'LORRY'),
      ],
      ['kalu-dodol'],
      ctx,
    );
    expect(list.map((p) => [p.batchId, p.stage, p.sellFirst, p.loadable])).toEqual([
      ['blocked', 'blocked', false, false],
      ['act', 'act_now', false, true],
      ['watch', 'watch', true, true],
      ['held', 'blocked', false, false],
      ['safe', 'safe', false, true],
    ]);
  });

  it('only includes the requested products', () => {
    const other = { ...batch('other', 30, 10, 'STORE'), productId: 'aluwa' };
    expect(loadingPriorities([other], ['kalu-dodol'], ctx)).toEqual([]);
  });
});
