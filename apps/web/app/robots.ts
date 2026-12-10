import type { MetadataRoute } from 'next';
import { PRIVATE_PATHS, siteUrl } from '../lib/seo';

/** /robots.txt (M8, SEO): crawl the shop, never the admin or a customer's own pages. */
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: { userAgent: '*', allow: '/', disallow: [...PRIVATE_PATHS] },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
