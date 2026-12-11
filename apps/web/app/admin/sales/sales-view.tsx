'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Button, DataTable, EmptyState, StatusChip, type DataTableColumn } from '@jogylink/ui';
import type { SaleListResponse, SaleResponse } from '@jogylink/shared';
import { DateRangeSelector } from '../../../components/date-range-selector';
import { describeRange, type DateRange } from '../../../lib/date-range';
import { formatRs } from '../../../lib/format';
import { ReceiptDialog } from './receipt-dialog';

const PAYMENT_LABEL: Record<SaleResponse['paymentType'], string> = {
  cash: 'Cash',
  part_cash: 'Part cash',
  credit: 'Credit',
};

function formatDateTime(at: Date): string {
  return new Date(at).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Colombo',
  });
}

export interface SalesViewProps {
  sales: SaleListResponse;
  range: DateRange;
  /** `range=30d` or `range=custom&from=…&to=…`, so paging keeps the range. */
  rangeQuery: string;
  /** The signed-in owner's name, stamped onto a reprint. */
  reprintedBy: string;
}

export function SalesView({ sales, range, rangeQuery, reprintedBy }: SalesViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [openSale, setOpenSale] = useState<SaleResponse | null>(null);

  const columns: readonly DataTableColumn<SaleResponse>[] = [
    {
      id: 'receiptNo',
      header: 'Receipt',
      cell: (s) => <span className="font-mono text-caption">{s.receiptNo}</span>,
    },
    { id: 'soldAt', header: 'Date', cell: (s) => formatDateTime(s.soldAt) },
    {
      id: 'shop',
      header: 'Shop',
      cell: (s) => (
        <span>
          {s.shopName}
          <span className="block font-mono text-caption text-stone">
            {s.shopCode}
            {s.routeLabel ? ` · ${s.routeLabel}` : ''}
          </span>
        </span>
      ),
    },
    { id: 'servedBy', header: 'Served by', cell: (s) => s.servedByName },
    {
      id: 'netBill',
      header: 'Net bill',
      className: 'text-right',
      cell: (s) => <span className="tabular-nums">{formatRs(s.netBill)}</span>,
    },
    {
      id: 'paid',
      header: 'Paid',
      className: 'text-right',
      cell: (s) => <span className="tabular-nums">{formatRs(s.paidAmount)}</span>,
    },
    {
      id: 'outstanding',
      header: 'Outstanding',
      className: 'text-right',
      cell: (s) => (
        <span className={`tabular-nums${s.outstandingBalance > 0 ? ' font-semibold' : ''}`}>
          {formatRs(s.outstandingBalance)}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (s) =>
        s.status === 'reversed' ? (
          <StatusChip tone="alarm" label="Reversed" />
        ) : (
          <StatusChip tone="neutral" label={PAYMENT_LABEL[s.paymentType]} icon={null} />
        ),
    },
    {
      id: 'receipt',
      header: 'Receipt',
      cell: (s) => (
        <Button variant="secondary" onClick={() => setOpenSale(s)}>
          View receipt
        </Button>
      ),
    },
  ];

  const lastPage = Math.max(1, Math.ceil(sales.total / sales.pageSize));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-h1 font-bold">Sales &amp; receipts</h1>
      <p className="mt-1 text-body text-stone">
        {sales.total === 0
          ? `No sales in ${describeRange(range)}`
          : `${sales.total} ${sales.total === 1 ? 'sale' : 'sales'} in ${describeRange(range)}`}
      </p>

      <div className="mt-4">
        <DateRangeSelector value={range} today={range.to} />
      </div>

      <div className="mt-6">
        {sales.total === 0 ? (
          <EmptyState
            title="No sales in this period"
            description="Choose a wider date range, or check that the vans have synced today’s rounds."
          />
        ) : (
          <DataTable
            caption={`Sales in ${describeRange(range)}`}
            columns={columns}
            rows={sales.items}
            getRowKey={(s) => s.id}
            selectedRowKey={openSale?.id}
            pagination={{
              page: sales.page,
              pageSize: sales.pageSize,
              totalRows: sales.total,
              // The server pages this list, so a page change is a new address, not local state.
              onPageChange: (page) => {
                const next = Math.min(Math.max(page, 1), lastPage);
                router.push(`${pathname}?${rangeQuery}&page=${next}`);
              },
            }}
          />
        )}
      </div>

      {openSale ? (
        <ReceiptDialog
          sale={openSale}
          reprintedBy={reprintedBy}
          onClose={() => setOpenSale(null)}
        />
      ) : null}
    </main>
  );
}
