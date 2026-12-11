'use client';

import { useState } from 'react';
import type {
  FeedbackSummaryResponse,
  WebCustomer,
  WebCustomerListResponse,
} from '@jogylink/shared';
import { DataTable, type DataTableColumn } from '@jogylink/ui';
import { BUSINESS_TIMEZONE } from '../../../lib/date-range';
import { formatRs } from '../../../lib/format';
import { FeedbackSection } from './feedback-section';

type Props = {
  data: WebCustomerListResponse;
  /** Left out when it could not be loaded: the customer list still shows. */
  feedback?: FeedbackSummaryResponse;
};

const date = (d: Date) =>
  d.toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: BUSINESS_TIMEZONE });

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-border bg-card p-4 shadow-level-1">
      <p className="text-caption font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 text-h2 font-bold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

/** The customer list, with a filter for customers who have ordered more than once. */
export function CustomersView({ data, feedback }: Props) {
  const [repeatOnly, setRepeatOnly] = useState(false);
  const rows = repeatOnly ? data.customers.filter((c) => c.repeat) : data.customers;

  const columns: DataTableColumn<WebCustomer>[] = [
    {
      id: 'customer',
      header: 'Customer',
      sortValue: (c) => c.name,
      cell: (c) => (
        <span>
          <span className="block font-semibold text-charcoal">{c.name}</span>
          <span className="block text-caption text-stone">{c.city}</span>
        </span>
      ),
    },
    {
      id: 'phone',
      header: 'Mobile',
      cell: (c) => (
        <a href={`tel:${c.phone}`} className="font-semibold text-brand underline">
          {c.phone}
        </a>
      ),
    },
    {
      id: 'orders',
      header: 'Orders',
      className: 'text-right tabular-nums',
      sortValue: (c) => c.orders,
      cell: (c) => c.orders,
    },
    {
      id: 'spent',
      header: 'Spent',
      className: 'text-right tabular-nums',
      sortValue: (c) => c.totalSpent,
      cell: (c) => formatRs(c.totalSpent),
    },
    {
      id: 'first',
      header: 'First order',
      sortValue: (c) => c.firstOrderAt.getTime(),
      cell: (c) => date(c.firstOrderAt),
    },
    {
      id: 'last',
      header: 'Last order',
      sortValue: (c) => c.lastOrderAt.getTime(),
      cell: (c) => date(c.lastOrderAt),
    },
    {
      id: 'type',
      header: 'Type',
      sortValue: (c) => (c.repeat ? 1 : 0),
      cell: (c) =>
        c.repeat ? (
          <span className="rounded-full bg-safe/15 px-2 py-0.5 text-caption font-semibold text-safe">
            Repeat
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-caption font-semibold text-stone">
            New
          </span>
        ),
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-h1 font-bold">Customers</h1>
      <p className="mt-1 text-body text-stone">
        Everyone who has bought from the website, grouped by mobile number. Cancelled and returned
        orders, and card orders not yet paid, are not counted.
      </p>

      <section
        aria-label="Customer summary"
        className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Stat label="Customers" value={String(data.totalCustomers)} />
        <Stat label="Repeat customers" value={String(data.repeatCustomers)} />
        <Stat label="Repeat rate" value={`${data.repeatRatePercent.toFixed(1)}%`} />
        <Stat label="Average spent" value={formatRs(data.averageSpent)} />
      </section>

      <label className="mt-6 inline-flex items-center gap-2 text-body font-semibold text-charcoal">
        <input
          type="checkbox"
          checked={repeatOnly}
          onChange={(e) => setRepeatOnly(e.target.checked)}
          className="h-5 w-5"
        />
        Show repeat customers only
      </label>

      <div className="mt-4">
        <DataTable
          caption="Website customers"
          columns={columns}
          rows={rows}
          getRowKey={(c) => c.phone}
          pageSize={20}
          emptyMessage={
            repeatOnly
              ? 'No customer has ordered more than once yet.'
              : 'No one has bought from the website yet.'
          }
        />
      </div>

      <p className="mt-4 text-caption text-muted-foreground">
        Use these numbers only about a customer&apos;s own orders. Promotional SMS would need each
        customer&apos;s consent first.
      </p>
      {feedback ? <FeedbackSection data={feedback} /> : null}
    </main>
  );
}
