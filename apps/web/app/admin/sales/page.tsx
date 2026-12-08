import type { ReactElement } from 'react';
import { SaleListResponseSchema } from '@jogylink/shared';
import { requireUser } from '../../../lib/session';
import { apiGet } from '../../../lib/server-api';
import { parseRange, rangeToQuery, todayIso } from '../../../lib/date-range';
import { SalesView } from './sales-view';

export const metadata = { title: 'Sales & receipts · JogyLink' };

const PAGE_SIZE = 25;

function pageFrom(params: Record<string, string | string[] | undefined>): number {
  const raw = Array.isArray(params.page) ? params.page[0] : params.page;
  const n = Number(raw);
  // Anything unusable is page 1 rather than an error: it is a URL, and people edit URLs.
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * A7 — sales and receipts, with reprint.
 *
 * Every van sale the server knows about, newest first, filtered by the date range in the address
 * so a page can be bookmarked and shared (the same `?range=` the dashboard and reports use).
 *
 * The list is paged by the server rather than fetched whole: a year of van rounds is tens of
 * thousands of rows, and `GET /sales` already pages.
 */
export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement | null> {
  const user = await requireUser();
  // The admin layout shows workers an owner-only message; do not fetch owner data for them.
  if (user.role !== 'owner') return null;

  const params = await searchParams;
  const range = parseRange(params, todayIso());
  const page = pageFrom(params);

  const query = new URLSearchParams({
    from: range.from,
    to: range.to,
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  const shopId = Array.isArray(params.shopId) ? params.shopId[0] : params.shopId;
  if (shopId) query.set('shopId', shopId);

  const sales = await apiGet(`/sales?${query.toString()}`, (value) =>
    SaleListResponseSchema.parse(value),
  );

  return (
    <SalesView
      sales={sales}
      range={range}
      rangeQuery={rangeToQuery(range)}
      reprintedBy={user.name}
    />
  );
}
