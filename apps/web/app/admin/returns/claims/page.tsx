import { z } from 'zod';
import { SupplierClaimGroupsOverviewSchema, SupplierClaimResponseSchema } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet } from '../../../../lib/server-api';
import { requireUser } from '../../../../lib/session';
import { ClaimsView } from './claims-view';

export const metadata = { title: 'Supplier Claims · JogyLink' };

export default async function SupplierClaimsPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const [overview, claims] = await Promise.all([
    apiGet('/returns/claim-groups', (v) => SupplierClaimGroupsOverviewSchema.parse(v)),
    apiGet('/returns/claims', (v) => z.array(SupplierClaimResponseSchema).parse(v)),
  ]);

  return <ClaimsView initialOverview={overview} initialClaims={claims} />;
}
