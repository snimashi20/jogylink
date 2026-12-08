import {
  ReorderListResponseSchema,
  StockAlertListResponseSchema,
  SupplierResponseSchema,
  type ReorderSupplierGroup,
} from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet, apiGetOrNull } from '../../../../lib/server-api';
import { requireUser } from '../../../../lib/session';
import { ReorderView, type SupplierDirectory } from './reorder-view';

export const metadata = { title: 'Reorder · JogyLink' };

/** Contact details (M2's supplier records) for the suppliers that have something to order. */
async function supplierDirectory(
  groups: readonly ReorderSupplierGroup[],
): Promise<SupplierDirectory> {
  const entries = await Promise.all(
    groups.map(async (group) => {
      if (!group.supplierId) return null;
      const supplier = await apiGetOrNull(`/suppliers/${group.supplierId}`, (value) =>
        SupplierResponseSchema.parse(value),
      );
      if (!supplier) return null;
      const details = {
        phone: supplier.phone,
        deliveryMethod: supplier.deliveryMethod,
        // The agreed terms for these products, not the supplier's general figure.
        leadTimeDays: Math.max(...group.lines.map((l) => l.leadTimeDays)),
        returnTerms: supplier.returnTerms,
        qualityRating: supplier.qualityRating,
      };
      return [group.supplierId, details] as const;
    }),
  );
  return Object.fromEntries(entries.filter((e) => e !== null));
}

export default async function ReorderPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const [reorder, alerts] = await Promise.all([
    apiGet('/reorder', (value) => ReorderListResponseSchema.parse(value)),
    apiGet('/stock-alerts?type=reorder&status=open&pageSize=100', (value) =>
      StockAlertListResponseSchema.parse(value),
    ),
  ]);

  const suppliers = await supplierDirectory(reorder.groups);

  return <ReorderView data={reorder} openAlerts={alerts.items} suppliers={suppliers} />;
}
