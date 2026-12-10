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
  async redirects() {
    return ADMIN_PAGES.flatMap((page) => [
      { source: `/${page}`, destination: `/admin/${page}`, permanent: false },
      { source: `/${page}/:path*`, destination: `/admin/${page}/:path*`, permanent: false },
    ]);
  },
};

export default nextConfig;
