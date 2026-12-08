import { describe, expect, it } from 'vitest';
import type { RouteListShop } from '../src/storage';
import {
  describeProgress,
  groupByRoute,
  nextShop,
  routeLabel,
  startOfBusinessDay,
} from '../src/screens/route-list-text';

function shop(over: Partial<RouteListShop> = {}): RouteListShop {
  return {
    id: 'shop-1',
    code: 'HR-012',
    name: 'Rathna Stores',
    phone: null,
    address: null,
    locality: 'Horana',
    creditLimitCents: 500_000,
    routeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    visitOrder: 1,
    isActive: true,
    serverBalanceCents: 0,
    balanceCents: 0,
    billedToday: false,
    ...over,
  };
}

describe('routeLabel', () => {
  it('names a route by a short form of its id, because no name reaches the device', () => {
    expect(routeLabel('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')).toBe('Route aaaaaaaa');
  });

  it('says plainly when a shop is on no route at all', () => {
    expect(routeLabel(null)).toBe('Not on a route');
  });
});

describe('groupByRoute', () => {
  it('keeps the order it was given and counts what is billed in each group', () => {
    const groups = groupByRoute([
      shop({ id: 'a', routeId: 'r1', visitOrder: 1, billedToday: true }),
      shop({ id: 'b', routeId: 'r1', visitOrder: 2 }),
      shop({ id: 'c', routeId: 'r2', visitOrder: 1, billedToday: true }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0]?.shops.map((s) => s.id)).toEqual(['a', 'b']);
    expect(groups[0]?.billed).toBe(1);
    expect(groups[1]?.billed).toBe(1);
  });

  it('does not merge two runs of the same route back together', () => {
    // The query orders by route, so this cannot happen — but a regrouping bug would hide rows,
    // and a list that silently drops a shop is worse than one that repeats a heading.
    const groups = groupByRoute([
      shop({ id: 'a', routeId: 'r1' }),
      shop({ id: 'b', routeId: 'r2' }),
      shop({ id: 'c', routeId: 'r1' }),
    ]);
    expect(groups.map((g) => g.routeId)).toEqual(['r1', 'r2', 'r1']);
    expect(groups.flatMap((g) => g.shops).map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('handles a device with nothing cached', () => {
    expect(groupByRoute([])).toEqual([]);
  });
});

describe('describeProgress', () => {
  it('counts what is done out of the round', () => {
    expect(describeProgress([shop({ billedToday: true }), shop({ id: 'b' })])).toBe(
      '1 of 2 shops billed today',
    );
  });

  it('uses the singular for a one-shop round', () => {
    expect(describeProgress([shop()])).toBe('0 of 1 shop billed today');
  });

  it('says why the list is empty rather than reporting 0 of 0', () => {
    expect(describeProgress([])).toBe('No shops on this device yet');
  });
});

describe('nextShop', () => {
  it('is the first unbilled shop in the order given', () => {
    const next = nextShop([
      shop({ id: 'a', billedToday: true }),
      shop({ id: 'b' }),
      shop({ id: 'c' }),
    ]);
    expect(next?.id).toBe('b');
  });

  it('is null once the round is complete, so the heading can say so', () => {
    expect(nextShop([shop({ billedToday: true })])).toBeNull();
  });
});

describe('startOfBusinessDay', () => {
  it('is local midnight in Colombo, not UTC midnight', () => {
    // 02:00 UTC on 8 Dec is 07:30 Colombo, so the day began at 18:30 UTC on 7 Dec.
    const start = startOfBusinessDay(new Date('2026-12-08T02:00:00Z'));
    expect(start.toISOString()).toBe('2026-12-07T18:30:00.000Z');
  });

  it('still returns today when the device clock is just past local midnight', () => {
    // 19:00 UTC on 7 Dec is 00:30 Colombo on 8 Dec: the round that just started, not yesterday.
    const start = startOfBusinessDay(new Date('2026-12-07T19:00:00Z'));
    expect(start.toISOString()).toBe('2026-12-07T18:30:00.000Z');
  });

  it('works for a zone behind UTC too', () => {
    const start = startOfBusinessDay(new Date('2026-12-08T04:00:00Z'), 'America/New_York');
    expect(start.toISOString()).toBe('2026-12-07T05:00:00.000Z');
  });
});
