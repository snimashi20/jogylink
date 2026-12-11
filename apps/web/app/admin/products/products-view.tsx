'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CircleCheck,
  CircleSlash,
  PackageCheck,
  Pencil,
  Percent,
  Plus,
  Power,
  PowerOff,
  Search,
  Tags,
} from 'lucide-react';
import { Button, ConfirmDialog } from '@jogylink/ui';
import type { Product } from '@jogylink/shared';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatMarkup, formatRs } from '../../../lib/format';
import { Avatar, PageHeader, Pill, StatTile } from '../_components/page-header';
import { RowButton } from '../_components/row-button';
import { ProductForm } from './product-form';

interface Props {
  products: Product[];
  defaultMarkup: number;
}

/** Screen A2: every product with the wholesale and website prices side by side. */
export function ProductsView({ products, defaultMarkup }: Props) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [deactivating, setDeactivating] = useState<Product | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        (showInactive || p.active) &&
        (q === '' || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)),
    );
  }, [products, search, showInactive]);

  const inactiveCount = products.filter((p) => !p.active).length;
  const liveCount = products.length - inactiveCount;
  const ownMarkupCount = products.filter((p) => p.retailMarkupOverride !== null).length;

  async function setActive(product: Product, active: boolean) {
    setNotice(null);
    try {
      await callApi('PATCH', `/products/${product.id}`, { active });
      router.refresh();
    } catch (err) {
      const detail = err instanceof ApiError && err.status === 0 ? ` ${err.message}` : '';
      setNotice(
        `Could not ${active ? 'turn on' : 'turn off'} ${product.name}.${detail || ' Try again.'}`,
      );
      throw err;
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="Inventory"
        title="Products"
        description={
          <>
            Wholesale prices are what you set. Website prices are worked out from them (shop-wide
            markup {formatMarkup(defaultMarkup)}).
          </>
        }
        action={
          <Button
            onClick={() => setAdding(true)}
            className="bg-gold! text-charcoal! shadow-level-2 hover:bg-gold! hover:brightness-95"
          >
            <Plus aria-hidden className="size-4" /> Add product
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile icon={<Tags />} label="Total products" value={products.length} />
        <StatTile
          icon={<PackageCheck />}
          label="Live products"
          value={liveCount}
          hint={inactiveCount > 0 ? `${inactiveCount} turned off` : 'All on sale'}
        />
        <StatTile
          icon={<Percent />}
          label="Shop-wide markup"
          value={`×${formatMarkup(defaultMarkup)}`}
          hint={ownMarkupCount > 0 ? `${ownMarkupCount} with their own` : 'No exceptions'}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-sand bg-white p-3 shadow-level-1">
        <label className="relative block">
          <span className="sr-only">Search products</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or code"
            className="h-10 w-80 max-w-full rounded-control border border-sand bg-cream/60 pr-3 pl-9 text-body transition-colors outline-offset-0 placeholder:text-stone focus:border-brand focus:bg-white focus:outline-2 focus:outline-brand/30"
          />
        </label>
        <div className="flex items-center gap-4">
          <p className="text-caption text-stone" aria-live="polite">
            Showing {visible.length} of {products.length}
          </p>
          {inactiveCount > 0 ? (
            <label className="flex cursor-pointer items-center gap-2 text-body">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
                className="size-4 accent-brand"
              />
              Show switched-off products ({inactiveCount})
            </label>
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

      {products.length === 0 ? (
        <div className="rounded-card border border-dashed border-sand bg-white p-12 text-center">
          <p className="text-h2 font-semibold">No products yet</p>
          <p className="mt-1 mb-4 text-body text-stone">Add your first product to start selling.</p>
          <Button onClick={() => setAdding(true)}>Add product</Button>
        </div>
      ) : visible.length === 0 ? (
        <p className="rounded-card border border-sand bg-white p-8 text-center text-body text-stone">
          No products match “{search.trim()}”. Check the spelling or clear the search.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
          <table className="w-full text-left text-body">
            <caption className="sr-only">Products with wholesale and website prices</caption>
            <thead className="border-b border-sand bg-cream text-caption font-semibold tracking-wide text-stone uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Code
                </th>
                <th scope="col" className="px-4 py-3">
                  Product
                </th>
                <th scope="col" className="px-4 py-3">
                  Sold by
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Wholesale
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Website
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr
                  key={p.id}
                  className={`border-b border-sand transition-colors last:border-0 hover:bg-cream/60 ${p.active ? '' : 'bg-cream/40 text-stone'}`}
                >
                  <td className="px-4 py-3">
                    <span className="rounded bg-sand/60 px-1.5 py-0.5 font-mono text-caption">
                      {p.sku}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={p.name} tone={p.active ? 'brand' : 'ink'} />
                      <span className="font-semibold">{p.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">{p.unitType === 'piece' ? 'Piece' : 'Weight'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatRs(p.wholesalePrice)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="font-semibold">{formatRs(p.retailPrice)}</span>
                    {p.retailMarkupOverride !== null ? (
                      <span className="block text-caption text-stone">
                        own markup ×{formatMarkup(p.retailMarkupOverride)}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    {p.active ? (
                      <Pill tone="safe" icon={<CircleCheck />}>
                        Active
                      </Pill>
                    ) : (
                      <Pill tone="muted" icon={<CircleSlash />}>
                        Switched off
                      </Pill>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <RowButton
                        icon={<Pencil />}
                        aria-label={`Edit ${p.name}`}
                        onClick={() => setEditing(p)}
                      >
                        Edit
                      </RowButton>
                      {p.active ? (
                        <RowButton
                          tone="danger"
                          icon={<PowerOff />}
                          aria-label={`Switch off ${p.name}`}
                          onClick={() => setDeactivating(p)}
                        >
                          Switch off
                        </RowButton>
                      ) : (
                        <RowButton
                          tone="success"
                          icon={<Power />}
                          aria-label={`Switch on ${p.name}`}
                          onClick={() => setActive(p, true).catch(() => undefined)}
                        >
                          Switch on
                        </RowButton>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ProductForm
        open={adding}
        onOpenChange={setAdding}
        defaultMarkup={defaultMarkup}
        onSaved={() => router.refresh()}
      />
      <ProductForm
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        product={editing ?? undefined}
        defaultMarkup={defaultMarkup}
        onSaved={() => router.refresh()}
      />
      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        confirmLabel="Switch off"
        message={`${deactivating?.name ?? 'This product'} will disappear from the POS and the website. Its history is kept and you can switch it back on any time.`}
        onConfirm={async () => {
          if (deactivating) await setActive(deactivating, false);
        }}
      />
    </div>
  );
}
