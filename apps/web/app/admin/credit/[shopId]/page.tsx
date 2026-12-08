import type { ReactElement } from 'react';
import { notFound } from 'next/navigation';
import { ShopLedgerResponseSchema } from '@jogylink/shared';
import { requireUser } from '../../../../lib/session';
import { apiGetOrNull } from '../../../../lib/server-api';
import { ShopLedgerView } from './shop-ledger-view';

export const metadata = { title: 'Shop statement · JogyLink' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A9 — one shop's statement: what it owes, how old the debt is, and every movement behind it. */
export default async function ShopLedgerPage({
  params,
}: {
  params: Promise<{ shopId: string }>;
}): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const { shopId } = await params;
  // A typed-in or stale address should show "not found", not a 400 from the API's uuid pipe.
  if (!UUID.test(shopId)) notFound();

  const ledger = await apiGetOrNull(`/credit/shops/${shopId}`, (value) =>
    ShopLedgerResponseSchema.parse(value),
  );
  if (!ledger) notFound();

  return <ShopLedgerView ledger={ledger} />;
}
