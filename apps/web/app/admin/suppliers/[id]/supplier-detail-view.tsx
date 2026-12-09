'use client';

import Link from 'next/link';
import { useId, useState, type FormEvent, type ReactElement } from 'react';
import { Plus, Star } from 'lucide-react';
import {
  ProductSupplierListResponseSchema,
  toCents,
  fromCents,
  type Product,
  type ProductSupplierListResponse,
  type ProductSupplierResponse,
  type SupplierPriceHistoryEntry,
  type SupplierPriceHistoryResponse,
  type SupplierResponse,
} from '@jogylink/shared';
import {
  Breadcrumb,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  StatusChip,
  type DataTableColumn,
} from '@jogylink/ui';
import { ApiError, callApi } from '../../../../lib/client-api';
import { formatRs } from '../../../../lib/format';
import {
  deliveryMethodMeta,
  formatBatchQty,
  formatColomboDateTime,
  qualityRatingMeta,
} from '../../../../lib/m2-display';
import { validateSupplierRatingForm } from '../../../../lib/supplier-form';
import { SupplierForm } from '../supplier-form';
import { ProductSupplierForm } from './product-supplier-form';

interface SupplierDetailViewProps {
  initialSupplier: SupplierResponse;
  priceHistory: SupplierPriceHistoryResponse;
  initialLinks: ProductSupplierListResponse;
  products: Product[];
}

function formatPriceDelta(current: number, previous: number | null): string {
  if (previous === null) return 'First batch';
  const diffCents = toCents(current) - toCents(previous);
  if (diffCents === 0) return 'No change';
  const sign = diffCents > 0 ? '+' : '-';
  return `${sign}${formatRs(fromCents(Math.abs(diffCents)))}`;
}

export function SupplierDetailView({
  initialSupplier,
  priceHistory,
  initialLinks,
  products,
}: SupplierDetailViewProps): ReactElement {
  const [supplier, setSupplier] = useState<SupplierResponse>(initialSupplier);
  const [links, setLinks] = useState<ProductSupplierListResponse>(initialLinks);
  const [editingSupplier, setEditingSupplier] = useState(false);

  const [ratingValue, setRatingValue] = useState(
    initialSupplier.qualityRating === null ? '' : String(initialSupplier.qualityRating),
  );
  const [ratingNotes, setRatingNotes] = useState(initialSupplier.qualityNotes ?? '');
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [ratingNotice, setRatingNotice] = useState<string | null>(null);
  const [ratingPending, setRatingPending] = useState(false);

  const [addingLink, setAddingLink] = useState(false);
  const [editingLink, setEditingLink] = useState<ProductSupplierResponse | null>(null);
  const [unlinking, setUnlinking] = useState<ProductSupplierResponse | null>(null);
  const [linksNotice, setLinksNotice] = useState<string | null>(null);

  const ratingSelectId = useId();
  const ratingNotesId = useId();

  const deliveryMeta = deliveryMethodMeta(supplier.deliveryMethod);
  const ratingMeta = qualityRatingMeta(supplier.qualityRating);

  async function refreshLinks() {
    setLinksNotice(null);
    try {
      const next = ProductSupplierListResponseSchema.parse(
        await callApi('GET', `/product-suppliers?supplierId=${supplier.id}&page=1&pageSize=100`),
      );
      setLinks(next);
    } catch (error) {
      setLinksNotice(
        error instanceof ApiError && error.message
          ? error.message
          : 'Could not reload agreed product terms.',
      );
    }
  }

  async function handleSaveRating(event: FormEvent) {
    event.preventDefault();
    setRatingNotice(null);
    const checked = validateSupplierRatingForm({
      qualityRating: ratingValue,
      qualityNotes: ratingNotes,
    });
    if (!checked.ok) {
      setRatingError(
        checked.errors.qualityRating ?? checked.errors.qualityNotes ?? 'Check the rating form.',
      );
      return;
    }

    setRatingError(null);
    setRatingPending(true);
    try {
      const updated = await callApi<SupplierResponse>(
        'PATCH',
        `/suppliers/${supplier.id}/rating`,
        checked.value,
      );
      setSupplier(updated);
      setRatingValue(updated.qualityRating === null ? '' : String(updated.qualityRating));
      setRatingNotes(updated.qualityNotes ?? '');
      setRatingNotice('Quality rating updated.');
    } catch (error) {
      setRatingError(
        error instanceof ApiError && error.message
          ? error.message
          : 'Could not update quality rating. Try again.',
      );
    } finally {
      setRatingPending(false);
    }
  }

  async function handleUnlink(link: ProductSupplierResponse) {
    await callApi('DELETE', `/product-suppliers/${link.id}`);
    await refreshLinks();
  }

  const linkColumns: DataTableColumn<ProductSupplierResponse>[] = [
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
      id: 'agreedPrice',
      header: 'Agreed price',
      className: 'tabular-nums',
      sortValue: (row) => row.agreedPrice,
      cell: (row) => formatRs(row.agreedPrice),
    },
    {
      id: 'leadTime',
      header: 'Lead time',
      className: 'tabular-nums',
      sortValue: (row) => row.leadTimeDays,
      cell: (row) => `${row.leadTimeDays} ${row.leadTimeDays === 1 ? 'day' : 'days'}`,
    },
    {
      id: 'moq',
      header: 'MOQ',
      className: 'tabular-nums',
      sortValue: (row) => row.moq ?? -1,
      cell: (row) => (row.moq === null ? <span className="text-stone">—</span> : row.moq),
    },
    {
      id: 'preferred',
      header: 'Priority',
      sortValue: (row) => (row.isPreferred ? 1 : 0),
      cell: (row) => (
        <StatusChip
          tone={row.isPreferred ? 'safe' : 'neutral'}
          label={row.isPreferred ? 'Preferred' : 'Standard'}
        />
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (row) => (
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setEditingLink(row)}>
            Edit terms
          </Button>
          <Button type="button" variant="text" onClick={() => setUnlinking(row)}>
            Unlink
          </Button>
        </div>
      ),
    },
  ];

  const historyColumns: DataTableColumn<SupplierPriceHistoryEntry>[] = [
    {
      id: 'batch',
      header: 'Batch',
      sortValue: (row) => row.batchCode,
      cell: (row) => (
        <Link
          href={`/batches/${row.batchId}`}
          className="font-mono font-semibold text-brand-deep hover:underline"
        >
          {row.batchCode}
        </Link>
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
      id: 'price',
      header: 'Purchase price',
      className: 'tabular-nums',
      sortValue: (row) => row.purchasePrice,
      cell: (row) => <span className="font-semibold">{formatRs(row.purchasePrice)}</span>,
    },
    {
      id: 'change',
      header: 'Change',
      cell: (row) => formatPriceDelta(row.purchasePrice, row.previousPurchasePrice),
    },
    {
      id: 'qty',
      header: 'Qty received',
      className: 'tabular-nums',
      sortValue: (row) => row.qtyReceived,
      cell: (row) => formatBatchQty(row.qtyReceived, row.unitType),
    },
    {
      id: 'receivedAt',
      header: 'Received',
      sortValue: (row) => row.receivedAt,
      cell: (row) => formatColomboDateTime(row.receivedAt),
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Suppliers', href: '/suppliers' }, { label: supplier.name }]} />

      <section className="mt-4 rounded-card border border-sand bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-h1 font-bold">{supplier.name}</h1>
              <StatusChip
                tone={supplier.isActive ? 'safe' : 'neutral'}
                label={supplier.isActive ? 'Active' : 'Inactive'}
              />
              <StatusChip tone={deliveryMeta.tone} label={deliveryMeta.label} />
              <StatusChip tone={ratingMeta.tone} label={ratingMeta.label} />
            </div>
            <p className="mt-1 font-mono text-caption text-stone">
              {supplier.code} · Default lead time {supplier.leadTimeDays}{' '}
              {supplier.leadTimeDays === 1 ? 'day' : 'days'}
            </p>
          </div>
          <Button type="button" variant="secondary" onClick={() => setEditingSupplier(true)}>
            Edit supplier
          </Button>
        </div>

        <dl className="mt-6 grid gap-4 border-t border-sand pt-4 text-body sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-caption font-semibold text-stone">Contact person</dt>
            <dd className="mt-0.5 text-charcoal">{supplier.contactPerson ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Phone</dt>
            <dd className="mt-0.5 text-charcoal">{supplier.phone ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Email</dt>
            <dd className="mt-0.5 text-charcoal">{supplier.email ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Address</dt>
            <dd className="mt-0.5 text-charcoal">{supplier.address ?? '—'}</dd>
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-caption font-semibold text-stone">Return terms</dt>
            <dd className="mt-0.5 text-charcoal">
              {supplier.returnTerms ?? 'No return terms recorded.'}
            </dd>
          </div>
        </dl>
      </section>

      <section className="mt-6 rounded-card border border-sand bg-white p-6">
        <div className="flex items-center gap-2">
          <Star aria-hidden className="size-5 text-brand" />
          <h2 className="text-h2 font-semibold">Quality rating</h2>
        </div>
        <p className="mt-1 text-body text-stone">
          Rate product freshness, packaging condition, and delivery reliability (1 = poor, 5 =
          excellent).
          {supplier.ratingUpdatedAt
            ? ` Last updated ${formatColomboDateTime(supplier.ratingUpdatedAt)}.`
            : ''}
        </p>

        <form onSubmit={handleSaveRating} noValidate className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={ratingSelectId} className="text-body font-semibold text-charcoal">
              Rating (1–5)
              <span className="ml-2 text-caption font-normal text-stone">
                <span aria-hidden="true">*</span> required
              </span>
            </label>
            <select
              id={ratingSelectId}
              value={ratingValue}
              onChange={(e) => {
                setRatingValue(e.target.value);
                setRatingError(null);
                setRatingNotice(null);
              }}
              className="h-11 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
            >
              <option value="">Select rating…</option>
              <option value="5">5 — Excellent</option>
              <option value="4">4 — Good</option>
              <option value="3">3 — Fair</option>
              <option value="2">2 — Below standard</option>
              <option value="1">1 — Poor</option>
            </select>
          </div>

          <div className="flex flex-col gap-1 sm:col-span-2">
            <label htmlFor={ratingNotesId} className="text-body font-semibold text-charcoal">
              Quality notes
            </label>
            <div className="flex flex-wrap gap-3">
              <input
                id={ratingNotesId}
                type="text"
                value={ratingNotes}
                onChange={(e) => {
                  setRatingNotes(e.target.value);
                  setRatingNotice(null);
                }}
                placeholder="Fresh stock, intact seals, on-time delivery"
                className="h-11 min-w-0 flex-1 rounded-control border border-sand bg-white px-3 text-body text-charcoal placeholder:text-stone focus:outline-2 focus:outline-brand"
              />
              <Button type="submit" loading={ratingPending} loadingLabel="Saving…">
                Save rating
              </Button>
            </div>
          </div>
        </form>

        {ratingError ? (
          <p role="alert" className="mt-3 text-body text-alarm">
            {ratingError}
          </p>
        ) : null}
        {ratingNotice ? (
          <p role="status" className="mt-3 text-body text-safe">
            {ratingNotice}
          </p>
        ) : null}
      </section>

      <section className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-h2 font-semibold">Agreed product terms</h2>
            <p className="text-body text-stone">
              Purchase prices, lead times, MOQs, and preferred supplier priority used for
              reordering.
            </p>
          </div>
          <Button type="button" onClick={() => setAddingLink(true)}>
            <Plus aria-hidden className="size-4" />
            Link product
          </Button>
        </div>

        {linksNotice ? (
          <p role="alert" className="mb-3 rounded-control bg-white px-3 py-2 text-body text-alarm">
            {linksNotice}
          </p>
        ) : null}

        {links.items.length === 0 ? (
          <EmptyState
            title="No products linked yet"
            description="Link products to record agreed purchase prices, lead times, and preferred supplier priority."
            action={
              <Button type="button" onClick={() => setAddingLink(true)}>
                Link product
              </Button>
            }
          />
        ) : (
          <DataTable
            caption="Agreed product terms for supplier"
            columns={linkColumns}
            rows={links.items}
            getRowKey={(row) => row.id}
            pageSize={100}
          />
        )}
      </section>

      <section className="mt-8">
        <div className="mb-3">
          <h2 className="text-h2 font-semibold">Purchase price history</h2>
          <p className="text-body text-stone">
            Recorded unit purchase prices across every batch received from this supplier.
          </p>
        </div>

        {priceHistory.items.length === 0 ? (
          <EmptyState
            title="No batches received yet"
            description="Purchase prices will appear here once goods-received batches are logged for this supplier."
          />
        ) : (
          <DataTable
            caption="Supplier purchase price history"
            columns={historyColumns}
            rows={priceHistory.items}
            getRowKey={(row) => row.batchId}
          />
        )}
      </section>

      <SupplierForm
        open={editingSupplier}
        onOpenChange={setEditingSupplier}
        supplier={supplier}
        onSaved={(updated) => {
          setSupplier(updated);
          setRatingValue(updated.qualityRating === null ? '' : String(updated.qualityRating));
          setRatingNotes(updated.qualityNotes ?? '');
        }}
      />

      <ProductSupplierForm
        open={addingLink}
        onOpenChange={setAddingLink}
        supplierId={supplier.id}
        defaultLeadTimeDays={supplier.leadTimeDays}
        products={products}
        existingLinks={links.items}
        onSaved={() => void refreshLinks()}
      />

      <ProductSupplierForm
        open={editingLink !== null}
        onOpenChange={(open) => {
          if (!open) setEditingLink(null);
        }}
        supplierId={supplier.id}
        defaultLeadTimeDays={supplier.leadTimeDays}
        products={products}
        existingLinks={links.items}
        editingLink={editingLink ?? undefined}
        onSaved={() => void refreshLinks()}
      />

      {unlinking ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setUnlinking(null);
          }}
          destructive
          itemName={unlinking.productName}
          confirmLabel="Unlink"
          message={`Remove agreed terms for ${unlinking.productName} from ${supplier.name}? This cannot be undone.`}
          onConfirm={() => handleUnlink(unlinking)}
          describeError={(err) =>
            err instanceof ApiError && err.message ? err.message : undefined
          }
        />
      ) : null}
    </main>
  );
}
