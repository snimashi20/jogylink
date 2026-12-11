import { unstable_rethrow } from 'next/navigation';
import { FeedbackSummaryResponseSchema, WebCustomerListResponseSchema } from '@jogylink/shared';
import { requireUser } from '../../../lib/session';
import { apiGet } from '../../../lib/server-api';
import { CustomersView } from './customers-view';

export const metadata = { title: 'Customers · JogyLink' };

/** M8 CRM — website customers: who buys online, and who comes back. */
export default async function CustomersPage() {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const [data, feedback] = await Promise.all([
    apiGet('/web-customers', WebCustomerListResponseSchema.parse),
    apiGet('/web-customers/feedback', FeedbackSummaryResponseSchema.parse).catch((err: unknown) => {
      unstable_rethrow(err);
      return undefined;
    }),
  ]);
  return <CustomersView data={data} feedback={feedback} />;
}
