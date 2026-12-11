import { notFound } from 'next/navigation';
import { z } from 'zod';
import { WebOrderResponseSchema } from '@jogylink/shared';
import { apiGetOrNull } from '../../../../lib/server-api';
import { requireUser } from '../../../../lib/session';
import { OrderDetail } from '../order-detail';

export const metadata = { title: 'Website order · JogyLink' };

type Props = { params: Promise<{ id: string }> };

/** A8 — one website order on its own page, opened from the list. */
export default async function WebOrderPage({ params }: Props) {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const order = await apiGetOrNull(`/web-orders/${id}`, WebOrderResponseSchema.parse);
  if (!order) notFound();
  return <OrderDetail order={order} />;
}
