'use client';

import Link from 'next/link';
import { useId, useRef, useState, type ReactElement } from 'react';
import { PackageCheck, Plus, ShieldAlert } from 'lucide-react';
import {
  BatchListResponseSchema,
  type BatchListResponse,
  type BatchResponse,
  type Product,
  type SupplierResponse,
} from '@jogylink/shared';
import {
  Button,
  EmptyState,
  FilterChips,
  SearchBar,
  type DataTableColumn,
  type FilterChipOption,
} from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';
import { formatBatchQty, formatColomboDateTime } from '../../../lib/m2-display';
import { Avatar, PageHeader, Pill, StatTile } from '../_components/page-header';
import { BatchForm } from './batch-form';

interface BatchesViewProps {
  initialBatches: BatchListResponse;
  products: Product[];
  suppliers: SupplierResponse[];
}

type HeldFilter = 'all' | 'available' | 'held';

const HELD_OPTIONS: ReadonlyArray<FilterChipOption<HeldFilter>> = [
  { value: 'all', label: 'All batches' },
  { value: 'available', label: 'Available' },
  { value: 'held', label: 'Held' },
];

export function BatchesView({
  initialBatches,
  products,
  suppliers,
}: BatchesViewProps): ReactElement {
  const [data, setData] = useState<BatchListResponse>(initialBatches);
  const [search, setSearch] = useState('');
  const [heldFilter, setHeldFilter] = useState<HeldFilter>('all');
  const [productId, setProductId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const requestId = useRef(0);
  const searchTimer = useRef<number | null>(null);
  const productFilterId = useId();
  const supplierFilterId = useId();

  async function fetchBatches(
    nextPage: number,
    nextSearch: string,
    nextHeld: HeldFilter,
    nextProductId: string,
    nextSupplierId: string,
  ) {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setNotice(null);

    const params = new URLSearchParams({
      page: String(nextPage),
      pageSize: String(data.pageSize),
    });
    if (nextSearch.trim()) params.set('query', nextSearch.trim());
    if (nextHeld !== 'all') params.set('held', String(nextHeld === 'held'));
    if (nextProductId) params.set('productId', nextProductId);
    if (nextSupplierId) params.set('supplierId', nextSupplierId);

    try {
      const response = BatchListResponseSchema.parse(
        await callApi('GET', `/batches?${params.toString()}`),
      );
      if (requestId.current !== currentRequest) return;
      setData(response);
    } catch (error) {
      if (requestId.current !== currentRequest) return;
      setNotice(
        error instanceof ApiError && error.message
          ? error.message
          : 'Could not load batches. Check the connection and try again.',
      );
    } finally {
      if (requestId.current === currentRequest) setLoading(false);
    }
  }

  function handleSearchChange(nextSearch: string) {
    setSearch(nextSearch);
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      void fetchBatches(1, nextSearch, heldFilter, productId, supplierId);
    }, 150);
  }

  function handleHeldChange(nextHeld: HeldFilter) {
    setHeldFilter(nextHeld);
    void fetchBatches(1, search, nextHeld, productId, supplierId);
  }

  function handleProductChange(nextProductId: string) {
    setProductId(nextProductId);
    void fetchBatches(1, search, heldFilter, nextProductId, supplierId);
  }

  function handleSupplierChange(nextSupplierId: string) {
    setSupplierId(nextSupplierId);
    void fetchBatches(1, search, heldFilter, productId, nextSupplierId);
  }

  function clearFilters() {
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    setSearch('');
    setHeldFilter('all');
    setProductId('');
    setSupplierId('');
    void fetchBatches(1, '', 'all', '', '');
  }

  const columns: DataTableColumn<BatchResponse>[] = [
    {
      id: 'batchCode',
      header: 'Batch',
      sortValue: (row) => row.batchCode,
      cell: (row) => (
        <div>
          <Link
            href={`/batches/${row.id}`}
            className="font-mono font-semibold text-brand-deep hover:underline"
          >
            {row.batchCode}
          </Link>
          <span className="block text-caption text-stone">
            {formatColomboDateTime(row.receivedAt)}
          </span>
        </div>
      ),
    },
    {
      id: 'product',
      header: 'Product',
      sortValue: (row) => row.productName,
      cell: (row) => (
        <div className="flex items-center gap-3">
          <Avatar name={row.productName} />
          <div>
            <span className="font-semibold text-charcoal">{row.productName}</span>
            <span className="block font-mono text-caption text-stone">{row.sku}</span>
          </div>
        </div>
      ),
    },
    {
      id: 'supplier',
      header: 'Supplier',
      sortValue: (row) => row.supplierName,
      cell: (row) => (
        <div>
          <Link
            href={`/suppliers/${row.supplierId}`}
            className="font-semibold text-brand-deep hover:underline"
          >
            {row.supplierName}
          </Link>
          <span className="block font-mono text-caption text-stone">{row.supplierCode}</span>
        </div>
      ),
    },
    {
      id: 'qty',
      header: 'Qty received',
      className: 'tabular-nums',
      sortValue: (row) => row.qtyReceived,
      cell: (row) => formatBatchQty(row.qtyReceived, row.unitType),
    },
    {
      id: 'purchasePrice',
      header: 'Purchase price',
      className: 'text-right tabular-nums',
      sortValue: (row) => row.purchasePrice,
      cell: (row) => <span className="font-semibold">{formatRs(row.purchasePrice)}</span>,
    },
    {
      id: 'dates',
      header: 'Production / Expiry',
      sortValue: (row) => row.expiryDate,
      cell: (row) => (
        <div className="tabular-nums text-caption">
          <span className="block text-stone">Prod: {row.productionDate}</span>
          <span className="block font-semibold text-charcoal">Exp: {row.expiryDate}</span>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      sortValue: (row) => (row.held ? 1 : 0),
      cell: (row) => (
        <Pill tone={row.held ? 'alarm' : 'safe'}>{row.held ? 'Held' : 'Available'}</Pill>
      ),
    },
  ];

  const hasFilters =
    search.trim() !== '' || heldFilter !== 'all' || productId !== '' || supplierId !== '';

  const heldOnPage = data.items.filter((row) => row.held).length;
  const firstRow = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const lastRow = Math.min(data.page * data.pageSize, data.total);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="Inventory"
        title="Goods received"
        description="Log supplier deliveries by batch with purchase price, production date, and expiry date."
        action={
          <Button
            type="button"
            onClick={() => setRecording(true)}
            className="bg-gold! text-charcoal! shadow-level-2 hover:bg-gold! hover:brightness-95"
          >
            <Plus aria-hidden className="size-4" />
            Record goods received
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          icon={<PackageCheck />}
          label="Batches"
          value={data.total}
          hint={hasFilters ? 'Matching filters' : 'All recorded'}
        />
        <StatTile
          icon={<PackageCheck />}
          label="Available"
          value={data.items.length - heldOnPage}
          hint="On this page"
        />
        <StatTile icon={<ShieldAlert />} label="Held" value={heldOnPage} hint="On this page" />
      </div>

      <div className="flex flex-col gap-3 rounded-card border border-sand bg-white p-4 shadow-level-1">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <SearchBar
            label="Search batches"
            placeholder="Search by batch code, product, SKU or supplier…"
            value={search}
            onChange={handleSearchChange}
            className="w-full max-w-sm"
          />
          <FilterChips
            label="Batch status"
            options={HELD_OPTIONS}
            value={heldFilter}
            onChange={handleHeldChange}
          />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-sand pt-3">
          <div className="flex flex-wrap gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={productFilterId} className="text-caption font-semibold text-charcoal">
                Product
              </label>
              <select
                id={productFilterId}
                value={productId}
                onChange={(e) => handleProductChange(e.target.value)}
                className="h-9 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
              >
                <option value="">All products</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} ({product.sku})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor={supplierFilterId}
                className="text-caption font-semibold text-charcoal"
              >
                Supplier
              </label>
              <select
                id={supplierFilterId}
                value={supplierId}
                onChange={(e) => handleSupplierChange(e.target.value)}
                className="h-9 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
              >
                <option value="">All suppliers</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name} ({supplier.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasFilters ? (
            <Button type="button" variant="text" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {notice ? (
        <p
          role="alert"
          className="rounded-control border border-alarm/30 bg-alarm/5 px-3 py-2 text-body text-alarm"
        >
          {notice}
        </p>
      ) : null}

      {data.items.length === 0 && !loading ? (
        <EmptyState
          icon={<PackageCheck className="h-6 w-6" />}
          title={hasFilters ? 'No batches match these filters' : 'No goods received yet'}
          description={
            hasFilters
              ? 'Try clearing your search or changing the batch filters.'
              : 'Record your first supplier delivery to track batch expiry dates and purchase prices.'
          }
          action={
            hasFilters ? (
              <Button type="button" variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button type="button" onClick={() => setRecording(true)}>
                Record goods received
              </Button>
            )
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
          <table className="w-full text-left text-body">
            <caption className="sr-only">Goods received batches</caption>
            <thead className="border-b border-sand bg-cream text-caption font-semibold tracking-wide text-stone uppercase">
              <tr>
                {columns.map((column) => (
                  <th key={column.id} scope="col" className="px-4 py-3">
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-sand transition-colors last:border-0 hover:bg-cream/60"
                >
                  {columns.map((column) => (
                    <td key={column.id} className="px-4 py-3 align-top">
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <nav
            aria-label="Goods received pagination"
            className="flex items-center justify-between gap-3 border-t border-sand px-4 py-3 text-caption text-stone"
          >
            <p>
              Showing {firstRow}–{lastRow} of {data.total}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void fetchBatches(data.page - 1, search, heldFilter, productId, supplierId)
                }
                {...(data.page <= 1
                  ? { disabled: true as const, disabledReason: 'Already on the first page' }
                  : { disabled: false as const })}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void fetchBatches(data.page + 1, search, heldFilter, productId, supplierId)
                }
                {...(lastRow >= data.total
                  ? { disabled: true as const, disabledReason: 'Already on the last page' }
                  : { disabled: false as const })}
              >
                Next
              </Button>
            </div>
          </nav>
        </div>
      )}

      <section aria-label="How a delivery is recorded" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <PackageCheck aria-hidden className="size-5 text-brand" /> One batch per delivery
          </p>
          <p className="mt-2 text-body text-stone">
            Each delivery gets a batch code, a purchase price, and production and expiry dates. That
            is what stock and expiry alerts use later.
          </p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <ShieldAlert aria-hidden className="size-5 text-brand" /> Hold a bad batch
          </p>
          <p className="mt-2 text-body text-stone">
            Available batches can be sold. Held batches stay out of the van and the website until
            you release them.
          </p>
        </div>
      </section>

      <BatchForm
        open={recording}
        onOpenChange={setRecording}
        products={products}
        suppliers={suppliers}
        onSaved={() => void fetchBatches(1, search, heldFilter, productId, supplierId)}
      />
    </div>
  );
}
