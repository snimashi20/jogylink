import { describe, expect, it } from 'vitest';
import {
  actualLeadTimeDays,
  applyReceipt,
  canMovePo,
  CancelPurchaseOrderSchema,
  CreatePurchaseOrderSchema,
  formatPoNumber,
  LogPurchaseOrderCallSchema,
  outstandingQty,
  PO_STATUSES,
  PO_TRANSITIONS,
  poLineStatus,
  PurchaseOrderNumberSchema,
  ReceivePurchaseOrderSchema,
  statusAfterCall,
  type PoLineQuantities,
} from '../src';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('PO status transitions', () => {
  it('follows draft → confirmed → partially_received → received → closed', () => {
    expect(canMovePo('draft', 'confirmed')).toBe(true);
    expect(canMovePo('confirmed', 'partially_received')).toBe(true);
    expect(canMovePo('partially_received', 'received')).toBe(true);
    expect(canMovePo('received', 'closed')).toBe(true);
  });

  it('can skip straight to received when everything arrives at once', () => {
    expect(canMovePo('confirmed', 'received')).toBe(true);
  });

  it('can be cancelled before any goods arrive, but not after', () => {
    expect(canMovePo('draft', 'cancelled')).toBe(true);
    expect(canMovePo('confirmed', 'cancelled')).toBe(true);
    expect(canMovePo('partially_received', 'cancelled')).toBe(false);
    expect(canMovePo('received', 'cancelled')).toBe(false);
  });

  it('a partial delivery can be short-closed', () => {
    expect(canMovePo('partially_received', 'closed')).toBe(true);
  });

  it('cannot skip the phone call: draft cannot be received', () => {
    expect(canMovePo('draft', 'partially_received')).toBe(false);
    expect(canMovePo('draft', 'received')).toBe(false);
  });

  it('closed and cancelled are final', () => {
    for (const to of PO_STATUSES) {
      expect(canMovePo('closed', to)).toBe(false);
      expect(canMovePo('cancelled', to)).toBe(false);
    }
  });

  it('every status has an entry (no status can get stuck by omission)', () => {
    expect(Object.keys(PO_TRANSITIONS).sort()).toEqual([...PO_STATUSES].sort());
  });
});

describe('the phone call', () => {
  it('agreed or partly available confirms the PO; cannot supply cancels it', () => {
    expect(statusAfterCall('agreed')).toBe('confirmed');
    expect(statusAfterCall('partly_available')).toBe('confirmed');
    expect(statusAfterCall('cannot_supply')).toBe('cancelled');
  });

  it('needs an expected delivery date unless the supplier cannot supply', () => {
    expect(LogPurchaseOrderCallSchema.safeParse({ outcome: 'agreed' }).success).toBe(false);
    expect(
      LogPurchaseOrderCallSchema.safeParse({ outcome: 'agreed', expectedDate: '2026-12-10' })
        .success,
    ).toBe(true);
    expect(LogPurchaseOrderCallSchema.safeParse({ outcome: 'cannot_supply' }).success).toBe(true);
  });

  it('rejects an impossible expected date', () => {
    expect(
      LogPurchaseOrderCallSchema.safeParse({ outcome: 'agreed', expectedDate: '2026-02-30' })
        .success,
    ).toBe(false);
  });
});

describe('requests', () => {
  it('a PO needs at least one line and each product only once', () => {
    expect(CreatePurchaseOrderSchema.safeParse({ supplierId: uuid(1), lines: [] }).success).toBe(
      false,
    );
    const line = { productId: uuid(2), orderedQty: 10 };
    expect(
      CreatePurchaseOrderSchema.safeParse({ supplierId: uuid(1), lines: [line, line] }).success,
    ).toBe(false);
    expect(
      CreatePurchaseOrderSchema.safeParse({ supplierId: uuid(1), lines: [line] }).success,
    ).toBe(true);
  });

  it('ordered quantity must be a positive whole number', () => {
    for (const orderedQty of [0, -1, 1.5]) {
      expect(
        CreatePurchaseOrderSchema.safeParse({
          supplierId: uuid(1),
          lines: [{ productId: uuid(2), orderedQty }],
        }).success,
      ).toBe(false);
    }
  });

  it('cancelling requires a reason', () => {
    expect(CancelPurchaseOrderSchema.safeParse({ reason: '' }).success).toBe(false);
    expect(CancelPurchaseOrderSchema.safeParse({ reason: '  ' }).success).toBe(false);
    expect(
      CancelPurchaseOrderSchema.safeParse({ reason: 'Owner found a cheaper supplier' }).success,
    ).toBe(true);
  });

  it('a receipt cannot list the same batch twice for one line', () => {
    const line = { poLineId: uuid(3), receivedQty: 5, batchId: uuid(4) };
    expect(ReceivePurchaseOrderSchema.safeParse({ lines: [line, line] }).success).toBe(false);
    expect(ReceivePurchaseOrderSchema.safeParse({ lines: [line] }).success).toBe(true);
  });
});

describe('PO numbers', () => {
  it('formats as PO-YYYY-NNNNN', () => {
    expect(formatPoNumber(2026, 42)).toBe('PO-2026-00042');
    expect(PurchaseOrderNumberSchema.safeParse('PO-2026-00042').success).toBe(true);
    expect(PurchaseOrderNumberSchema.safeParse('PO-26-42').success).toBe(false);
  });

  it('refuses out-of-range parts', () => {
    expect(() => formatPoNumber(2026, 0)).toThrow(RangeError);
    expect(() => formatPoNumber(2026, 100_000)).toThrow(RangeError);
    expect(() => formatPoNumber(26, 1)).toThrow(RangeError);
  });
});

describe('receiving goods', () => {
  const lines: PoLineQuantities[] = [
    { id: 'l1', orderedQty: 100, receivedQty: 0, status: 'open' },
    { id: 'l2', orderedQty: 60, receivedQty: 0, status: 'open' },
  ];
  const receive = (...r: Array<[string, number]>) => ({
    lines: r.map(([poLineId, receivedQty], i) => ({ poLineId, receivedQty, batchId: uuid(i + 1) })),
  });

  it('a partial receipt → partially_received', () => {
    const result = applyReceipt({ status: 'confirmed', lines }, receive(['l1', 40]));
    expect(result.status).toBe('partially_received');
    expect(result.lines.find((l) => l.id === 'l1')).toMatchObject({
      receivedQty: 40,
      status: 'partial',
    });
    expect(result.overReceipts).toEqual([]);
  });

  it('receiving everything → received', () => {
    const result = applyReceipt({ status: 'confirmed', lines }, receive(['l1', 100], ['l2', 60]));
    expect(result.status).toBe('received');
  });

  it('adds to what earlier deliveries brought', () => {
    const first = applyReceipt({ status: 'confirmed', lines }, receive(['l1', 40], ['l2', 60]));
    const second = applyReceipt({ status: first.status, lines: first.lines }, receive(['l1', 60]));
    expect(second.status).toBe('received');
    expect(second.lines.find((l) => l.id === 'l1')?.receivedQty).toBe(100);
  });

  it('flags an over-receipt instead of silently accepting it', () => {
    const result = applyReceipt({ status: 'confirmed', lines }, receive(['l1', 110], ['l2', 60]));
    expect(result.overReceipts).toEqual([{ poLineId: 'l1', overReceivedQty: 10 }]);
    expect(result.lines.find((l) => l.id === 'l1')?.receivedQty).toBe(110);
  });

  it('reports only the new excess on a later over-receipt', () => {
    const first = applyReceipt({ status: 'confirmed', lines }, receive(['l1', 105]));
    const second = applyReceipt({ status: first.status, lines: first.lines }, receive(['l1', 3]));
    expect(second.overReceipts).toEqual([{ poLineId: 'l1', overReceivedQty: 3 }]);
  });

  it('ignores cancelled lines when deciding whether everything has arrived', () => {
    const withCancelled: PoLineQuantities[] = [
      { id: 'l1', orderedQty: 100, receivedQty: 0, status: 'open' },
      { id: 'l2', orderedQty: 60, receivedQty: 0, status: 'cancelled' },
    ];
    expect(
      applyReceipt({ status: 'confirmed', lines: withCancelled }, receive(['l1', 100])).status,
    ).toBe('received');
  });

  it('refuses goods for a draft, closed or cancelled PO', () => {
    for (const status of ['draft', 'closed', 'cancelled', 'received'] as const) {
      expect(() => applyReceipt({ status, lines }, receive(['l1', 1]))).toThrow(RangeError);
    }
  });

  it('refuses an unknown or cancelled line', () => {
    expect(() => applyReceipt({ status: 'confirmed', lines }, receive(['nope', 1]))).toThrow(
      RangeError,
    );
    const cancelled: PoLineQuantities[] = [
      { id: 'l1', orderedQty: 5, receivedQty: 0, status: 'cancelled' },
    ];
    expect(() =>
      applyReceipt({ status: 'confirmed', lines: cancelled }, receive(['l1', 1])),
    ).toThrow(RangeError);
  });

  it('does not change the lines it was given', () => {
    applyReceipt({ status: 'confirmed', lines }, receive(['l1', 40]));
    expect(lines[0]?.receivedQty).toBe(0);
  });
});

describe('line helpers', () => {
  it('works out a line status from quantities', () => {
    expect(poLineStatus(10, 0)).toBe('open');
    expect(poLineStatus(10, 4)).toBe('partial');
    expect(poLineStatus(10, 10)).toBe('received');
    expect(poLineStatus(10, 12)).toBe('received');
  });

  it('outstanding quantity is what is still to arrive — the confirmed inbound for reordering', () => {
    expect(outstandingQty({ orderedQty: 100, receivedQty: 40, status: 'partial' })).toBe(60);
    expect(outstandingQty({ orderedQty: 100, receivedQty: 110, status: 'received' })).toBe(0);
    expect(outstandingQty({ orderedQty: 100, receivedQty: 0, status: 'cancelled' })).toBe(0);
  });

  it('actual lead time counts Colombo calendar days from the call to the delivery', () => {
    // Called 09:00 Colombo on Dec 1; delivered 05:00 Colombo on Dec 6 (still Dec 5 in UTC).
    expect(
      actualLeadTimeDays(
        new Date('2026-12-01T09:00:00+05:30'),
        new Date('2026-12-06T05:00:00+05:30'),
      ),
    ).toBe(5);
  });
});
