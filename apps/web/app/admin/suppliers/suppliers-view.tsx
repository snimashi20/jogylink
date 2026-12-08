'use client';

import Link from 'next/link';
import { useRef, useState, type ReactElement } from 'react';
import { Plus, Truck } from 'lucide-react';
import {
  SupplierListResponseSchema,
  type SupplierDeliveryMethod,
  type SupplierListResponse,
  type SupplierResponse,
} from '@jogylink/shared';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FilterChips,
  SearchBar,
  StatusChip,
  type DataTableColumn,
  type FilterChipOption,
} from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { deliveryMethodMeta, qualityRatingMeta } from '../../../lib/m2-display';
import { SupplierForm } from './supplier-form';

interface SuppliersViewProps {
  initialSuppliers: SupplierListResponse;
}

type DeliveryFilter = 'all' | SupplierDeliveryMethod;
type ActiveFilter = 'active' | 'all' | 'inactive';

const DELIVERY_OPTIONS: ReadonlyArray<FilterChipOption<DeliveryFilter>> = [
  { value: 'all', label: 'All methods' },
  { value: 'doorstep', label: 'Doorstep' },
  { value: 'courier', label: 'Courier' },
];

const ACTIVE_OPTIONS: ReadonlyArray<FilterChipOption<ActiveFilter>> = [
  { value: 'active', label: 'Active' },
  { value: 'all', label: 'All statuses' },
  { value: 'inactive', label: 'Inactive' },
];

export function SuppliersView({ initialSuppliers }: SuppliersViewProps): ReactElement {
  const [data, setData] = useState<SupplierListResponse>(initialSuppliers);
  const [search, setSearch] = useState('');
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>('all');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('active');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<SupplierResponse | null>(null);
  const [toggling, setToggling] = useState<SupplierResponse | null>(null);

  const requestId = useRef(0);
  const searchTimer = useRef<number | null>(null);

  async function fetchSuppliers(
    nextPage: number,
    nextSearch: string,
    nextDelivery: DeliveryFilter,
    nextActive: ActiveFilter,
  ) {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setNotice(null);

    const params = new URLSearchParams({
      page: String(nextPage),
      pageSize: String(data.pageSize),
    });
    if (nextSearch.trim()) params.set('query', nextSearch.trim());
    if (nextDelivery !== 'all') params.set('deliveryMethod', nextDelivery);
    if (nextActive !== 'all') params.set('active', String(nextActive === 'active'));

    try {
      const response = SupplierListResponseSchema.parse(
        await callApi('GET', `/suppliers?${params.toString()}`),
      );
      if (requestId.current !== currentRequest) return;
      setData(response);
    } catch (error) {
      if (requestId.current !== currentRequest) return;
      setNotice(
        error instanceof ApiError && error.message
          ? error.message
          : 'Could not load suppliers. Check the connection and try again.',
      );
    } finally {
      if (requestId.current === currentRequest) setLoading(false);
    }
  }

  function handleSearchChange(nextSearch: string) {
    setSearch(nextSearch);
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      void fetchSuppliers(1, nextSearch, deliveryFilter, activeFilter);
    }, 150);
  }

  function handleDeliveryChange(nextDelivery: DeliveryFilter) {
    setDeliveryFilter(nextDelivery);
    void fetchSuppliers(1, search, nextDelivery, activeFilter);
  }

  function handleActiveChange(nextActive: ActiveFilter) {
    setActiveFilter(nextActive);
    void fetchSuppliers(1, search, deliveryFilter, nextActive);
  }

  function clearFilters() {
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    setSearch('');
    setDeliveryFilter('all');
    setActiveFilter('active');
    void fetchSuppliers(1, '', 'all', 'active');
  }

  async function toggleActive(supplier: SupplierResponse) {
    setNotice(null);
    await callApi('PATCH', `/suppliers/${supplier.id}`, { isActive: !supplier.isActive });
    await fetchSuppliers(data.page, search, deliveryFilter, activeFilter);
  }

  const columns: DataTableColumn<SupplierResponse>[] = [
    {
      id: 'supplier',
      header: 'Supplier',
      sortValue: (row) => row.name,
      cell: (row) => (
        <div>
          <Link
            href={`/suppliers/${row.id}`}
            className="font-semibold text-brand-deep hover:underline"
          >
            {row.name}
          </Link>
          <span className="block font-mono text-caption text-stone">
            {row.code}
            {row.contactPerson ? ` · ${row.contactPerson}` : ''}
            {row.phone ? ` · ${row.phone}` : ''}
          </span>
        </div>
      ),
    },
    {
      id: 'delivery',
      header: 'Delivery',
      sortValue: (row) => row.deliveryMethod,
      cell: (row) => {
        const meta = deliveryMethodMeta(row.deliveryMethod);
        return <StatusChip tone={meta.tone} label={meta.label} />;
      },
    },
    {
      id: 'leadTime',
      header: 'Lead time',
      className: 'tabular-nums',
      sortValue: (row) => row.leadTimeDays,
      cell: (row) => `${row.leadTimeDays} ${row.leadTimeDays === 1 ? 'day' : 'days'}`,
    },
    {
      id: 'rating',
      header: 'Quality',
      sortValue: (row) => row.qualityRating ?? -1,
      cell: (row) => {
        const meta = qualityRatingMeta(row.qualityRating);
        return <StatusChip tone={meta.tone} label={meta.label} />;
      },
    },
    {
      id: 'status',
      header: 'Status',
      sortValue: (row) => (row.isActive ? 1 : 0),
      cell: (row) => (
        <StatusChip
          tone={row.isActive ? 'safe' : 'neutral'}
          label={row.isActive ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (row) => (
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setEditing(row)}>
            Edit
          </Button>
          <Button type="button" variant="text" onClick={() => setToggling(row)}>
            {row.isActive ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      ),
    },
  ];

  const hasFilters = search.trim() !== '' || deliveryFilter !== 'all' || activeFilter !== 'active';

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold">Suppliers</h1>
          <p className="mt-1 text-body text-stone">
            Approved producers, delivery terms, quality ratings, and agreed purchase prices.
          </p>
        </div>
        <Button type="button" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          Add supplier
        </Button>
      </div>

      <div className="mt-6 flex flex-col gap-3 rounded-card border border-sand bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <SearchBar
            label="Search suppliers"
            placeholder="Search by code, name, contact or phone…"
            value={search}
            onChange={handleSearchChange}
            className="w-full max-w-sm"
          />
          <FilterChips
            label="Status"
            options={ACTIVE_OPTIONS}
            value={activeFilter}
            onChange={handleActiveChange}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-sand pt-3">
          <FilterChips
            label="Delivery method"
            showLabel
            options={DELIVERY_OPTIONS}
            value={deliveryFilter}
            onChange={handleDeliveryChange}
          />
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
            icon={<Truck className="h-6 w-6" />}
            title={hasFilters ? 'No suppliers match these filters' : 'No suppliers added yet'}
            description={
              hasFilters
                ? 'Try clearing the search or choosing another delivery method or status.'
                : 'Add your first supplier to start recording goods received and agreed pricing.'
            }
            action={
              hasFilters ? (
                <Button type="button" variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <Button type="button" onClick={() => setAdding(true)}>
                  Add supplier
                </Button>
              )
            }
          />
        ) : (
          <DataTable
            caption="Suppliers directory"
            columns={columns}
            rows={data.items}
            getRowKey={(row) => row.id}
            loading={loading}
            pagination={{
              page: data.page,
              pageSize: data.pageSize,
              totalRows: data.total,
              onPageChange: (nextPage) =>
                void fetchSuppliers(nextPage, search, deliveryFilter, activeFilter),
            }}
          />
        )}
      </div>

      <SupplierForm
        open={adding}
        onOpenChange={setAdding}
        onSaved={() => void fetchSuppliers(1, search, deliveryFilter, activeFilter)}
      />

      <SupplierForm
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        supplier={editing ?? undefined}
        onSaved={() => void fetchSuppliers(data.page, search, deliveryFilter, activeFilter)}
      />

      {toggling ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setToggling(null);
          }}
          destructive={toggling.isActive}
          itemName={toggling.name}
          confirmLabel={toggling.isActive ? 'Deactivate' : `Activate ${toggling.name}`}
          message={
            toggling.isActive
              ? 'Deactivated suppliers cannot receive new batches until activated again.'
              : `Allow ${toggling.name} to supply new batches again?`
          }
          onConfirm={() => toggleActive(toggling)}
          describeError={(err) =>
            err instanceof ApiError && err.message ? err.message : undefined
          }
        />
      ) : null}
    </main>
  );
}
