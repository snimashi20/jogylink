import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // @jogylink/ui ships TypeScript source, so Next compiles it together with the app.
  transpilePackages: ['@jogylink/ui'],
  // The shop's home page is /shop (the owner's admin is at /admin). Without this, a customer
  // or a search engine opening the bare address would get a 404.
  async redirects() {
    return [{ source: '/', destination: '/shop', permanent: false }];
  },
};

export default nextConfig;
