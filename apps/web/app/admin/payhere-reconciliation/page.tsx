import { PayHereReconciliationResponseSchema, type PayHereOutcome } from '@jogylink/shared';
import Link from 'next/link';
import { BUSINESS_TIMEZONE } from '../../../lib/date-range';
import { apiGet } from '../../../lib/server-api';
import { requireUser } from '../../../lib/session';

export const metadata = { title: 'PayHere reconciliation · JogyLink' };

const labels: Record<PayHereOutcome, string> = {
  applied: 'Applied',
  duplicate: 'Duplicate notification',
  stale: 'Late notification',
  unmatched_order: 'Order not found',
  amount_mismatch: 'Amount or currency mismatch',
  no_payment_status: 'No matching payment status',
  unapplied_success: 'Successful payment not applied',
  order_cancelled: 'Payment for a cancelled order',
};

const receivedTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: BUSINESS_TIMEZONE,
});
const amountFormat = new Intl.NumberFormat('en-LK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

type Filter = 'attention' | 'all';
function href(filter: Filter, page = 1) {
  return `/admin/payhere-reconciliation?outcome=${filter}&page=${page}`;
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function PayHereReconciliationPage({ searchParams }: Props) {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const params = await searchParams;
  const filter = params.outcome === 'all' ? 'all' : 'attention';
  const requestedPage = typeof params.page === 'string' ? Number(params.page) : 1;
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const result = await apiGet(
    `/payments/payhere/reconciliation?outcome=${filter}&page=${page}`,
    PayHereReconciliationResponseSchema.parse,
  );
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <section className="space-y-4" aria-label="PayHere reconciliation">
      <nav aria-label="Payment notifications" className="flex flex-wrap gap-2">
        {(['attention', 'all'] as const).map((value) => (
          <Link
            key={value}
            href={href(value)}
            aria-current={filter === value ? 'page' : undefined}
            className={`rounded-full border px-3 py-1 text-body font-semibold ${filter === value ? 'border-brand bg-brand text-white' : 'border-sand bg-white text-charcoal'}`}
          >
            {value === 'all' ? 'All notifications' : `Needs attention (${result.needingAttention})`}
          </Link>
        ))}
      </nav>
      {result.items.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-left text-body">
            <caption className="sr-only">Verified PayHere payment notifications</caption>
            <thead className="bg-muted text-caption">
              <tr>
                {[
                  'Received (Sri Lanka)',
                  'Order / payment ID',
                  'Reported amount',
                  'PayHere status',
                  'Reconciliation outcome',
                ].map((heading) => (
                  <th key={heading} scope="col" className="p-3">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.items.map((item) => (
                <tr key={item.id} className="border-t border-border align-top">
                  <td className="p-3">
                    <time dateTime={item.receivedAt.toISOString()}>
                      {receivedTime.format(item.receivedAt)}
                    </time>
                  </td>
                  <td className="p-3">
                    <strong>{item.orderNumber ?? item.orderId}</strong>
                    {item.orderNumber && item.orderId !== item.orderNumber && (
                      <div>Order ID {item.orderId}</div>
                    )}
                    <div>Payment ID {item.paymentId}</div>
                  </td>
                  <td className="whitespace-nowrap p-3">
                    {item.currency} {amountFormat.format(item.amount)}
                  </td>
                  <td className="p-3">
                    <span className="capitalize">{item.statusMeaning}</span> ({item.statusCode})
                    {item.statusMessage && <div>{item.statusMessage}</div>}
                  </td>
                  <td className="p-3">
                    <strong>{labels[item.outcome]}</strong>
                    {item.outcomeDetail && <div>{item.outcomeDetail}</div>}
                    {item.appliedPaymentStatus && (
                      <div>
                        Order payment status set to {item.appliedPaymentStatus.replaceAll('_', ' ')}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-lg border border-border bg-card p-4">
          {page > 1
            ? 'There are no notifications on this page.'
            : filter === 'attention'
              ? 'No payment notifications need attention.'
              : 'No verified PayHere notifications have been received.'}
        </p>
      )}
      <nav aria-label="Notification pages" className="flex flex-wrap items-center gap-4 text-body">
        {page > 1 && (
          <Link className="font-semibold underline" href={href(filter, Math.min(page - 1, pages))}>
            Previous page
          </Link>
        )}
        {page <= pages && (
          <span>
            Page {page} of {pages} · {result.total}{' '}
            {result.total === 1 ? 'notification' : 'notifications'}
          </span>
        )}
        {page < pages && (
          <Link className="font-semibold underline" href={href(filter, page + 1)}>
            Next page
          </Link>
        )}
      </nav>
    </section>
  );
}
