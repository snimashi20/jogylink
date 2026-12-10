import { describe, expect, it } from 'vitest';
import { RouteReconciliationPayloadSchema } from '../src';

const valid = {
  v: 1,
  uuid: '10000000-0000-4000-8000-000000000001',
  routeRunId: '20000000-0000-4000-8000-000000000002',
  countedAt: '2026-12-11T08:00:00.000Z',
  userId: '30000000-0000-4000-8000-000000000003',
  lorryCounts: [{ productId: '40000000-0000-4000-8000-000000000004', quantity: 12 }],
  returnCrateCounts: [
    {
      returnUnit: 'piece',
      isPartial: true,
      unitsPerPack: 10,
      quantity: 3,
      returnIds: ['50000000-0000-4000-8000-000000000005'],
    },
  ],
};

describe('RouteReconciliationPayloadSchema', () => {
  it('accepts product stock and separately grouped partial return counts', () => {
    expect(RouteReconciliationPayloadSchema.parse(valid)).toMatchObject({
      v: 1,
      lorryCounts: valid.lorryCounts,
    });
  });

  it('requires pack size for partial piece returns', () => {
    expect(() =>
      RouteReconciliationPayloadSchema.parse({
        ...valid,
        returnCrateCounts: [{ returnUnit: 'piece', isPartial: true, quantity: 3, returnIds: [] }],
      }),
    ).toThrow();
  });

  it('rejects a return id duplicated across crate groups', () => {
    expect(() =>
      RouteReconciliationPayloadSchema.parse({
        ...valid,
        returnCrateCounts: [
          valid.returnCrateCounts[0],
          {
            returnUnit: 'piece',
            isPartial: false,
            quantity: 1,
            returnIds: valid.returnCrateCounts[0].returnIds,
          },
        ],
      }),
    ).toThrow();
  });

  it('rejects duplicate product count lines and invalid quantities', () => {
    expect(() =>
      RouteReconciliationPayloadSchema.parse({
        ...valid,
        lorryCounts: [valid.lorryCounts[0], valid.lorryCounts[0]],
      }),
    ).toThrow();
    expect(() =>
      RouteReconciliationPayloadSchema.parse({
        ...valid,
        lorryCounts: [{ ...valid.lorryCounts[0], quantity: -1 }],
      }),
    ).toThrow();
  });
});
