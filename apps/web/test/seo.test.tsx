// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import robots from '../app/robots';
import sitemap from '../app/sitemap';
import ProductPage, { generateMetadata } from '../app/(shop)/product/[sku]/page';
import { metadata as catalogueMeta } from '../app/(shop)/catalogue/page';
import { metadata as contactMeta } from '../app/(shop)/contact/page';
import { metadata as giftMeta } from '../app/(shop)/gift-packs/page';
import { metadata as storyMeta } from '../app/(shop)/our-story/page';
import { metadata as tradeMeta } from '../app/(shop)/trade-enquiry/page';
import { metadata as homeMeta } from '../app/(shop)/shop/page';
import { metadata as policiesMeta } from '../app/(shop)/policies/page';
import nextConfig from '../next.config';
import { jsonLd, siteUrl } from '../lib/seo';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const dodol = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  unitType: 'piece' as const,
  retailPrice: 165,
};
const loose = {
  id: '22222222-2222-4222-8222-222222222222',
  sku: 'AL-LOOSE',
  name: 'Aluwa (loose)',
  unitType: 'weight' as const,
  retailPrice: 1200,
};

function mockApi(status: number, body: unknown = [dodol, loose]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}

beforeEach(() => {
  vi.stubEnv('WEB_PUBLIC_URL', 'https://jogy.example.lk/');
  vi.stubEnv('SHOP_PHONE', '');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('siteUrl', () => {
  it('uses WEB_PUBLIC_URL without a trailing slash, and the dev address when unset', () => {
    expect(siteUrl()).toBe('https://jogy.example.lk');
    expect(siteUrl({})).toBe('http://localhost:3027');
  });
});

describe('/robots.txt', () => {
  it('allows the shop, blocks admin and private customer pages, and points to the sitemap', () => {
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    expect(rule.allow).toBe('/');
    for (const path of ['/admin', '/login', '/cart', '/checkout', '/my-orders', '/track']) {
      expect(rule.disallow).toContain(path);
    }
    expect(r.sitemap).toBe('https://jogy.example.lk/sitemap.xml');
  });
});

describe('/sitemap.xml', () => {
  it('lists the public pages and every product sold online, with absolute URLs', async () => {
    mockApi(200);
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toEqual([
      'https://jogy.example.lk/shop',
      'https://jogy.example.lk/catalogue',
      'https://jogy.example.lk/gift-packs',
      'https://jogy.example.lk/our-story',
      'https://jogy.example.lk/contact',
      'https://jogy.example.lk/trade-enquiry',
      'https://jogy.example.lk/policies',
      'https://jogy.example.lk/product/KD-250',
    ]);
    // Private pages and products sold by weight (not online) are never listed.
    expect(urls.join(' ')).not.toMatch(/admin|cart|checkout|track|AL-LOOSE/);
  });

  it('still lists the public pages when the API is down', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    expect(await sitemap()).toHaveLength(7);
  });
});

describe('page metadata', () => {
  it('gives every public page a title, description and canonical link', () => {
    const pages = [
      [homeMeta, '/shop'],
      [catalogueMeta, '/catalogue'],
      [giftMeta, '/gift-packs'],
      [storyMeta, '/our-story'],
      [contactMeta, '/contact'],
      [tradeMeta, '/trade-enquiry'],
      [policiesMeta, '/policies'],
    ] as const;
    for (const [meta, path] of pages) {
      expect(meta.title).toMatch(/Jogy Products/);
      expect(String(meta.description).length).toBeGreaterThan(40);
      expect(meta.alternates?.canonical).toBe(path);
      expect(meta.openGraph).toMatchObject({ siteName: 'Jogy Products', url: path });
      expect(meta.robots).toBeUndefined();
    }
  });

  it('gives a product its own canonical link, and keeps an unknown product out of search', async () => {
    mockApi(200);
    const meta = await generateMetadata({ params: Promise.resolve({ sku: 'KD-250' }) });
    expect(meta.alternates?.canonical).toBe('/product/KD-250');
    expect(meta.description).toMatch(/Order online/);
    const missing = await generateMetadata({ params: Promise.resolve({ sku: 'NOPE' }) });
    expect(missing.robots).toEqual({ index: false });
  });
});

describe('product structured data', () => {
  function structuredData(container: HTMLElement) {
    const script = container.querySelector('script[type="application/ld+json"]');
    return JSON.parse(script!.innerHTML) as Record<string, unknown>[];
  }

  it('describes the product, its LKR price and the breadcrumb', async () => {
    mockApi(200);
    const { container } = render(await ProductPage({ params: Promise.resolve({ sku: 'KD-250' }) }));
    const [product, crumbs] = structuredData(container);
    expect(product).toMatchObject({
      '@type': 'Product',
      name: 'Kalu Dodol 250g',
      sku: 'KD-250',
      url: 'https://jogy.example.lk/product/KD-250',
      offers: { '@type': 'Offer', price: '165.00', priceCurrency: 'LKR' },
    });
    expect(crumbs).toMatchObject({ '@type': 'BreadcrumbList' });
    expect((crumbs!.itemListElement as { name: string }[]).map((i) => i.name)).toEqual([
      'Home',
      'Products',
      'Kalu Dodol 250g',
    ]);
  });

  it('gives no price offer for a product not sold online', async () => {
    mockApi(200);
    const { container } = render(
      await ProductPage({ params: Promise.resolve({ sku: 'AL-LOOSE' }) }),
    );
    expect(structuredData(container)[0]).not.toHaveProperty('offers');
  });

  it('escapes "<" so data can never close the script tag', () => {
    expect(jsonLd({ name: '</script><b>' })).not.toContain('<');
  });
});

describe('home redirect', () => {
  it('sends the bare address to the shop home page', async () => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toContainEqual({ source: '/', destination: '/shop', permanent: false });
  });
});
