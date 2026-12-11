'use client';

import Link from 'next/link';
import { useRef, useState, type ReactElement } from 'react';
import { Phone, Plus, Star, Truck } from 'lucide-react';
import {
  SupplierListResponseSchema,
  type SupplierDeliveryMethod,
  type SupplierListResponse,
  type SupplierResponse,
} from '@jogylink/shared';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FilterChips,
  SearchBar,
  type DataTableColumn,
  type FilterChipOption,
} from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { deliveryMethodMeta, qualityRatingMeta } from '../../../lib/m2-display';
import { Avatar, PageHeader, Pill, StatTile } from '../_components/page-header';
import { RowButton } from '../_components/row-button';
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
        <div className="flex items-center gap-3">
          <Avatar name={row.name} />
          <div>
            <Link
              href={`/suppliers/${row.id}`}
              className="font-semibold text-charcoal underline-offset-2 hover:underline"
            >
              {row.name}
            </Link>
            <span className="block font-mono text-caption text-stone">
              {row.code}
              {row.contactPerson ? ` · ${row.contactPerson}` : ''}
              {row.phone ? ` · ${row.phone}` : ''}
            </span>
          </div>
        </div>
      ),
    },
    {
      id: 'delivery',
      header: 'Delivery',
      sortValue: (row) => row.deliveryMethod,
      cell: (row) => {
        const meta = deliveryMethodMeta(row.deliveryMethod);
        return (
          <Pill tone={row.deliveryMethod === 'doorstep' ? 'brand' : 'muted'}>{meta.label}</Pill>
        );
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
        const tone =
          meta.tone === 'safe' ? 'safe' : meta.tone === 'alarm' ? 'alarm' : meta.tone === 'watch' ? 'gold' : 'muted';
        return <Pill tone={tone}>{meta.label}</Pill>;
      },
    },
    {
      id: 'status',
      header: 'Status',
      sortValue: (row) => (row.isActive ? 1 : 0),
      cell: (row) => (
        <Pill tone={row.isActive ? 'safe' : 'muted'}>{row.isActive ? 'Active' : 'Inactive'}</Pill>
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (row) => (
        <div className="flex justify-end gap-2">
          <RowButton type="button" onClick={() => setEditing(row)}>
            Edit
          </RowButton>
          <RowButton
            type="button"
            tone={row.isActive ? 'danger' : 'success'}
            onClick={() => setToggling(row)}
          >
            {row.isActive ? 'Deactivate' : 'Activate'}
          </RowButton>
        </div>
      ),
    },
  ];

  const hasFilters = search.trim() !== '' || deliveryFilter !== 'all' || activeFilter !== 'active';

  const doorstepOnPage = data.items.filter((row) => row.deliveryMethod === 'doorstep').length;
  const activeOnPage = data.items.filter((row) => row.isActive).length;
  const firstRow = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const lastRow = Math.min(data.page * data.pageSize, data.total);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="Inventory"
        title="Suppliers"
        description="Approved producers, delivery terms, quality ratings, and agreed purchase prices."
        action={
          <Button
            type="button"
            onClick={() => setAdding(true)}
            className="bg-gold! text-charcoal! shadow-level-2 hover:bg-gold! hover:brightness-95"
          >
            <Plus aria-hidden className="size-4" />
            Add supplier
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          icon={<Truck />}
          label="Suppliers"
          value={data.total}
          hint={hasFilters ? 'Matching filters' : 'On the list'}
        />
        <StatTile icon={<Phone />} label="Doorstep" value={doorstepOnPage} hint="On this page" />
        <StatTile icon={<Star />} label="Active" value={activeOnPage} hint="On this page" />
      </div>

      <div className="flex flex-col gap-3 rounded-card border border-sand bg-white p-4 shadow-level-1">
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
        <p
          role="alert"
          className="rounded-control border border-alarm/30 bg-alarm/5 px-3 py-2 text-body text-alarm"
        >
          {notice}
        </p>
      ) : null}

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
        <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
          <table className="w-full text-left text-body">
            <caption className="sr-only">Suppliers directory</caption>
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
            aria-label="Suppliers pagination"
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
                  void fetchSuppliers(data.page - 1, search, deliveryFilter, activeFilter)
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
                  void fetchSuppliers(data.page + 1, search, deliveryFilter, activeFilter)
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

      <section aria-label="How suppliers are used" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <Truck aria-hidden className="size-5 text-brand" /> Who brings the goods
          </p>
          <p className="mt-2 text-body text-stone">
            Doorstep means they deliver to you. Courier means you arrange the pickup. Lead time is
            how many days to plan before the stock runs out.
          </p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <Star aria-hidden className="size-5 text-brand" /> Quality and status
          </p>
          <p className="mt-2 text-body text-stone">
            The rating is out of 5. Deactivate a supplier to stop new batches. Their old batches
            and claims stay in the history.
          </p>
        </div>
      </section>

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
    </div>
  );
}
