import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { WebProductSchema } from '@jogylink/shared';
import { formatRs } from '../../../../lib/format';
import { publicGet } from '../../../../lib/public-api';
import { shopContact, telHref } from '../../../../lib/shop-contact';
import { withPhotos } from '../../../../lib/shop-images';
import {
  breadcrumbJsonLd,
  jsonLd,
  pageMetadata,
  productJsonLd,
  siteUrl,
} from '../../../../lib/seo';
import { isSoldOnline, productHref, type ShopProduct } from '../../../../lib/shop-products';
import { Breadcrumb, ProductIllustration } from '../../shop-ui';
import { AddToCartPanel } from './add-to-cart-panel';

// Same as the catalogue: rendered per request, and the product list is reused for 60 s only
// because publicGet passes its own revalidate (force-dynamic would otherwise make it no-store).
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ sku: string }> };

/**
 * The product with this SKU, or null. Read from the public catalogue (active products only), so
 * an unknown or switched-off product is not found. generateMetadata and the page make the same
 * request, which Next.js answers once.
 */
async function findProduct(sku: string): Promise<ShopProduct | null> {
  const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
    revalidateSeconds: 60,
  });
  if (result.kind !== 'ok') return null;
  const product = result.data.find((p) => p.sku === sku);
  return product ? withPhotos([product])[0]! : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await findProduct((await params).sku);
  if (!product) return { title: 'Product not found · Jogy Products', robots: { index: false } };
  return pageMetadata({
    title: `${product.name} · Jogy Products`,
    description: isSoldOnline(product)
      ? `${product.name}, a traditional Sri Lankan sweet from trusted local makers. Order online from Jogy Products, delivered by courier.`
      : `${product.name}, a traditional Sri Lankan sweet from Jogy Products. Call or WhatsApp to order.`,
    path: productHref(product.sku),
  });
}

/** W3 — Product details. Retail price only; the wholesale price is never sent to this page. */
export default async function ProductPage({ params }: Props) {
  const product = await findProduct((await params).sku);
  if (!product) notFound();

  const soldOnline = isSoldOnline(product);
  const { phone } = shopContact();
  const base = siteUrl();
  const url = `${base}${productHref(product.sku)}`;
  const structuredData = [
    productJsonLd(product, { url, soldOnline }),
    breadcrumbJsonLd([
      { name: 'Home', url: `${base}/shop` },
      { name: 'Products', url: `${base}/catalogue` },
      { name: product.name, url },
    ]),
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(structuredData) }}
      />
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: product.name }]} />

      <div className="mt-6 grid gap-8 md:grid-cols-2">
        <div className="overflow-hidden rounded-card border border-border bg-card p-3 shadow-level-1">
          {product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt={product.name}
              className="aspect-square w-full rounded-card object-cover"
            />
          ) : (
            <ProductIllustration
              name={product.name}
              className="aspect-square w-full rounded-card"
            />
          )}
        </div>

        <div>
          <h1 className="text-h1 font-bold text-foreground">{product.name}</h1>
          {soldOnline ? (
            <>
              <p className="mt-1 text-body text-muted-foreground">Per pack</p>
              <p className="mt-3 text-h2 font-bold tabular-nums text-foreground">
                {formatRs(product.retailPrice)}
              </p>
              <p className="mt-1 text-caption text-muted-foreground">
                Delivery is added at checkout. Pay the courier in cash when it arrives.
              </p>
              <AddToCartPanel product={{ id: product.id, name: product.name }} />
            </>
          ) : (
            // Sold by weight: there is no unit or pack size to show yet, so neither a price nor
            // an order button would mean anything here (see sellableOnline).
            <p className="mt-4 rounded-card border border-border bg-card p-4 text-body font-semibold text-foreground">
              Sold in our shop only
            </p>
          )}

          <section aria-labelledby="product-info" className="mt-8">
            <h2 id="product-info" className="text-h3 font-bold text-foreground">
              Product information
            </h2>
            {/* We have no ingredient, allergen, storage or producer data: never invent it. */}
            <p className="mt-2 text-body text-muted-foreground">
              Ingredients, allergens and storage details are printed on the pack.
              {phone && (
                <>
                  {' '}
                  Call or WhatsApp{' '}
                  <a href={telHref(phone)} className="font-semibold text-primary underline">
                    {phone.display}
                  </a>{' '}
                  if you need them before ordering.
                </>
              )}
            </p>
          </section>

          <Link
            href="/catalogue"
            className="mt-8 inline-block text-body font-semibold text-primary underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
          >
            ← Back to all products
          </Link>
        </div>
      </div>
    </main>
  );
}
