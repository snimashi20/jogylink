import type { RouteListShop } from '../storage';

/**
 * The wording and grouping of the POS route list, kept apart from the view so the rules can be
 * tested without rendering React Native.
 */

export interface RouteGroup {
  routeId: string | null;
  /** What the rider sees above the group. */
  label: string;
  shops: RouteListShop[];
  billed: number;
}

/**
 * No route NAME reaches the device.
 *
 * `CachedShop` carries `routeId` and nothing else (`packages/shared/src/sync.ts`), so a route can
 * only be named by its id. Showing a short form of the id is ugly but true; printing "Route 1"
 * would be a guess, and a rider told "Route 1" when the owner calls it "Route C" is being
 * misled about which round they are on. Carrying the route name in the sync payload is the real
 * fix and belongs in the contract, not in a label invented here.
 */
export function routeLabel(routeId: string | null): string {
  return routeId === null ? 'Not on a route' : `Route ${routeId.slice(0, 8)}`;
}

/** Groups the rows as they arrive — the query has already ordered them by route, then visit. */
export function groupByRoute(shops: readonly RouteListShop[]): RouteGroup[] {
  const groups: RouteGroup[] = [];
  for (const shop of shops) {
    let group = groups.at(-1);
    if (!group || group.routeId !== shop.routeId) {
      group = { routeId: shop.routeId, label: routeLabel(shop.routeId), shops: [], billed: 0 };
      groups.push(group);
    }
    group.shops.push(shop);
    if (shop.billedToday) group.billed += 1;
  }
  return groups;
}

/** "4 of 12 shops billed" — the one number a rider checks before driving home. */
export function describeProgress(shops: readonly RouteListShop[]): string {
  const total = shops.length;
  if (total === 0) return 'No shops on this device yet';
  const billed = shops.filter((s) => s.billedToday).length;
  return `${billed} of ${total} ${total === 1 ? 'shop' : 'shops'} billed today`;
}

/**
 * The next shop to visit: the first in visit order not yet billed today.
 *
 * Null once everything is billed, which is what turns the heading into "round complete" rather
 * than pointing at a shop that has already been served.
 */
export function nextShop(shops: readonly RouteListShop[]): RouteListShop | null {
  return shops.find((s) => !s.billedToday) ?? null;
}

/**
 * The start of the rider's day, in the business's time zone.
 *
 * "Billed today" has to mean the shop's today. A device left on overnight, or one whose clock is
 * set to another zone, would otherwise keep yesterday's round marked as done.
 */
export function startOfBusinessDay(now: Date, timeZone = 'Asia/Colombo'): Date {
  // en-CA prints YYYY-MM-DD; building the day back up gives local midnight in that zone.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  const offsetMinutes = zoneOffsetMinutes(now, timeZone);
  const utcMidnight = Date.parse(`${day}T00:00:00Z`);
  return new Date(utcMidnight - offsetMinutes * 60_000);
}

/** How far ahead of UTC the zone is, in minutes, at `at`. */
function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const hour = get('hour') === 24 ? 0 : get('hour');
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    hour,
    get('minute'),
    get('second'),
  );
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}
