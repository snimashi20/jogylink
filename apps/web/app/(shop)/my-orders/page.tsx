import type { Metadata } from 'next';
import { MyOrdersView } from './my-orders-view';

// Private to the device that opens it: nothing here for search engines.
export const metadata: Metadata = {
  title: 'My orders · Jogy Products',
  robots: { index: false, follow: false },
};

/** W8 — My orders. The list lives in this browser (lib/my-orders.ts), so the view is a client one. */
export default function MyOrdersPage() {
  return <MyOrdersView />;
}
