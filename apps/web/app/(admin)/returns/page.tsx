import { ReturnListResponseSchema } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet } from '../../../lib/server-api';
import { requireUser } from '../../../lib/session';
import { ReturnsView } from './returns-view';

export const metadata = { title: 'Returns · JogyLink' };

export default async function ReturnsPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const returnsData = await apiGet('/returns?page=1&pageSize=25', (value) =>
    ReturnListResponseSchema.parse(value),
  );

  return <ReturnsView initialReturns={returnsData} />;
}
