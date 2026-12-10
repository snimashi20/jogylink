import type { ReactElement } from 'react';
import { AgeingReportResponseSchema } from '@jogylink/shared';
import { requireUser } from '../../../lib/session';
import { apiGet } from '../../../lib/server-api';
import { CreditView } from './credit-view';

export const metadata = { title: 'Credit ledger · JogyLink' };

/**
 * A9 — the credit ledger. This page lists every shop that owes money, worst first; one shop's
 * statement is at /credit/[shopId].
 *
 * There is no date range here. A debt is what a shop owes now, so the figures are taken as at
 * the moment the page loads and the heading says so.
 */
export default async function CreditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement | null> {
  const user = await requireUser();
  // The admin layout shows workers an owner-only message; do not fetch owner data for them.
  if (user.role !== 'owner') return null;

  const params = await searchParams;
  const only = (Array.isArray(params.only) ? params.only[0] : params.only) === 'overdue';

  const report = await apiGet('/credit/ageing', (value) => AgeingReportResponseSchema.parse(value));

  return <CreditView report={report} overdueOnly={only} />;
}
