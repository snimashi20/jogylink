import type { NextConfig } from 'next';

/**
 * M2 and M3 screens link to `/batches`, `/suppliers`, `/inventory`, `/alerts/expiry` and
 * `/purchase-orders`, but those pages live under `/admin`. These redirects make every such link
 * land on the right page without editing another module's code.
 */
const ADMIN_PAGES = ['batches', 'suppliers', 'inventory', 'alerts', 'purchase-orders'];

const nextConfig: NextConfig = {
  // @jogylink/ui ships TypeScript source, so Next compiles it together with the app.
  transpilePackages: ['@jogylink/ui'],

   // The shop's home page is /shop (the owner's admin is at /admin). Without this, a customer
  // or a search engine opening the bare address would get a 404.
  async redirects() {
    return [
      { source: '/', destination: '/shop', permanent: false },
      ...ADMIN_PAGES.flatMap((page) => [
        { source: `/${page}`, destination: `/admin/${page}`, permanent: false },
        { source: `/${page}/:path*`, destination: `/admin/${page}/:path*`, permanent: false },
      ]),
    ];
  }, // The shop's home page is /shop (the owner's admin is at /admin). Without this, a customer
  // or a search engine opening the bare address would get a 404

};

export default nextConfig;
