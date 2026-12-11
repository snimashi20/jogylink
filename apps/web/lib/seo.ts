import type { Metadata } from 'next';

/**
 * M8 SEO helpers for the public shop: one site address, canonical links, Open Graph and the
 * structured data search engines read. Only facts the site already states go in here.
 */

export const SITE_NAME = 'Jogy Products';

/**
 * The public website's address. The same WEB_PUBLIC_URL the API uses for SMS tracking links,
 * so there is one setting for "where the shop lives". Falls back to the local dev address.
 */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.WEB_PUBLIC_URL?.trim() || 'http://localhost:3027';
  return raw.replace(/\/+$/, '');
}

/** Pages a customer can land on from a search. Their order is the sitemap's order. */
export const PUBLIC_PAGES = [
  { path: '/shop', priority: 1, changeFrequency: 'weekly' },
  { path: '/catalogue', priority: 0.9, changeFrequency: 'daily' },
  { path: '/gift-packs', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/our-story', priority: 0.5, changeFrequency: 'yearly' },
  { path: '/contact', priority: 0.5, changeFrequency: 'yearly' },
  { path: '/trade-enquiry', priority: 0.5, changeFrequency: 'yearly' },
  { path: '/policies', priority: 0.4, changeFrequency: 'yearly' },
] as const;

/**
 * Never indexed: the owner's admin, login, internal routes, and the customer's own cart,
 * checkout, order list and tracking links (a tracking link is private to one customer).
 */
export const PRIVATE_PATHS = [
  '/admin',
  '/login',
  '/session',
  '/backend',
  '/dev',
  '/cart',
  '/checkout',
  '/my-orders',
  '/track',
] as const;

/** Title, description, canonical link and Open Graph for one public page. */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: 'en_LK',
      url: path,
      title,
      description,
    },
  };
}

/** JSON for a <script type="application/ld+json">: "<" is escaped so it can never close the tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** schema.org Product for W3. The offer is only given when the product is sold online. */
export function productJsonLd(
  product: { sku: string; name: string; retailPrice: number },
  options: { url: string; soldOnline: boolean },
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    sku: product.sku,
    url: options.url,
    brand: { '@type': 'Brand', name: SITE_NAME },
    ...(options.soldOnline
      ? {
          offers: {
            '@type': 'Offer',
            url: options.url,
            price: product.retailPrice.toFixed(2),
            priceCurrency: 'LKR',
            seller: { '@type': 'Organization', name: SITE_NAME },
          },
        }
      : {}),
  };
}

/** schema.org BreadcrumbList, matching the breadcrumb the page shows. */
export function breadcrumbJsonLd(items: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}
