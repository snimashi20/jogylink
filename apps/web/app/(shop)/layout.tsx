import type { ReactNode } from 'react';
import { ShopHeader } from './shop-header';

/** The public website for individual customers (M8). No login needed anywhere in this group. */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-cream">
      <ShopHeader />
      {children}
    </div>
  );
}
