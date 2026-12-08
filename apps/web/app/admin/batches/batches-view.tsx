'use client';

import Link from 'next/link';
import { useId, useRef, useState, type ReactElement } from 'react';
import { PackageCheck, Plus } from 'lucide-react';
import {
  BatchListResponseSchema,
  type BatchListResponse,
  type BatchResponse,
  type Product,
  type SupplierResponse,
} from '@jogylink/shared';
import {
  Button,
  DataTable,
  EmptyState,
  FilterChips,
  SearchBar,
  StatusChip,
  type DataTableColumn,
  type FilterChipOption,
} from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';
import { formatBatchQty, formatColomboDateTime } from '../../../lib/m2-display';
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
        <div>
          <span className="font-semibold text-charcoal">{row.productName}</span>
          <span className="block font-mono text-caption text-stone">{row.sku}</span>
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
        <StatusChip tone={row.held ? 'alarm' : 'safe'} label={row.held ? 'Held' : 'Available'} />
      ),
    },
  ];

  const hasFilters =
    search.trim() !== '' || heldFilter !== 'all' || productId !== '' || supplierId !== '';

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold">Goods received</h1>
          <p className="mt-1 text-body text-stone">
            Log supplier deliveries by batch with purchase price, production date, and expiry date.
          </p>
        </div>
        <Button type="button" onClick={() => setRecording(true)}>
          <Plus aria-hidden className="size-4" />
          Record goods received
        </Button>
      </div>

      <div className="mt-6 flex flex-col gap-3 rounded-card border border-sand bg-white p-4">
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
        <p role="alert" className="mt-4 rounded-control bg-white px-3 py-2 text-body text-alarm">
          {notice}
        </p>
      ) : null}

      <div className="mt-4">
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
          <DataTable
            caption="Goods received batches"
            columns={columns}
            rows={data.items}
            getRowKey={(row) => row.id}
            loading={loading}
            pagination={{
              page: data.page,
              pageSize: data.pageSize,
              totalRows: data.total,
              onPageChange: (nextPage) =>
                void fetchBatches(nextPage, search, heldFilter, productId, supplierId),
            }}
          />
        )}
      </div>

      <BatchForm
        open={recording}
        onOpenChange={setRecording}
        products={products}
        suppliers={suppliers}
        onSaved={() => void fetchBatches(1, search, heldFilter, productId, supplierId)}
      />
    </main>
  );
}
