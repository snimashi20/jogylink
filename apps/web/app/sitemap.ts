import type { MetadataRoute } from 'next';
import { z } from 'zod';
import { WebProductSchema } from '@jogylink/shared';
import { publicGet } from '../lib/public-api';
import { PUBLIC_PAGES, siteUrl } from '../lib/seo';
import { isSoldOnline, productHref } from '../lib/shop-products';

// Built per request from the live catalogue, so a new product is listed without a rebuild.
export const dynamic = 'force-dynamic';

/** /sitemap.xml (M8, SEO): the public pages, then every product sold online. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const pages: MetadataRoute.Sitemap = PUBLIC_PAGES.map((p) => ({
    url: `${base}${p.path}`,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));

  try {
    const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
      revalidateSeconds: 60,
    });
    if (result.kind !== 'ok') return pages;
    const products: MetadataRoute.Sitemap = result.data.filter(isSoldOnline).map((p) => ({
      url: `${base}${productHref(p.sku)}`,
      changeFrequency: 'weekly',
      priority: 0.7,
    }));
    return [...pages, ...products];
  } catch {
    // The API is down: still give search engines the pages that do not depend on it.
    return pages;
  }
}
