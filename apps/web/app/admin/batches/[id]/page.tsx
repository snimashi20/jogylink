import { BatchResponseSchema } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { notFound } from 'next/navigation';
import { apiGetOrNull } from '../../../../lib/server-api';
import { requireUser } from '../../../../lib/session';
import { BatchDetailView } from './batch-detail-view';

export const metadata = { title: 'Batch detail · JogyLink' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A3 detail — one batch: product, supplier, cost, dates, hold status, and notes. */
export default async function BatchDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const batch = await apiGetOrNull(`/batches/${id}`, (value) => BatchResponseSchema.parse(value));
  if (!batch) notFound();

  return <BatchDetailView initialBatch={batch} />;
}
