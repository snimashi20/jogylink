import {
  CodCashSummaryResponseSchema,
  WEB_ORDER_STATUSES,
  WebOrderListResponseSchema,
  type WebOrderStatus,
} from '@jogylink/shared';
import { unstable_rethrow } from 'next/navigation';
import { requireUser } from '../../../lib/session';
import { apiGet } from '../../../lib/server-api';
import { WebOrdersView } from './web-orders-view';

export const metadata = { title: 'Website orders · JogyLink' };

type Props = { searchParams?: Promise<{ status?: string }> };

/** A8 — Website orders: confirm, pack, hand to the courier, follow up. */
export default async function WebOrdersPage({ searchParams }: Props) {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const requested = (await searchParams)?.status;
  const status = (WEB_ORDER_STATUSES as readonly string[]).includes(requested ?? '')
    ? (requested as WebOrderStatus)
    : undefined;

  const [list, codCash] = await Promise.all([
    apiGet(
      `/web-orders?pageSize=100${status ? `&status=${status}` : ''}`,
      WebOrderListResponseSchema.parse,
    ),
    // The COD figures are extra: if they fail, the order list still shows.
    apiGet('/web-orders/cod-cash', CodCashSummaryResponseSchema.parse).catch((err: unknown) => {
      unstable_rethrow(err);
      return undefined;
    }),
  ]);
  return <WebOrdersView orders={list.items} total={list.total} status={status} codCash={codCash} />;
}
