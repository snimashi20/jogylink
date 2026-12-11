'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  LayoutDashboard,
  Package,
  PackageCheck,
  ReceiptText,
  RotateCcw,
  Boxes,
  BellRing,
  ClipboardList,
  CreditCard,
  ShoppingBag,
  Store,
  Truck,
  Route as RouteIcon,
  BarChart3,
  Users,
  UserRound,
  Settings,
  Wallet,
} from 'lucide-react';

/**
 * The left rail, built to match OneShop POS's Sidebar: grouped sections, icon + label rows,
 * a filled pill for the active route. Colours come from the shadcn variable layer
 * (packages/ui/src/shadcn-theme.css), so the active row is Bucket Red here and blue there.
 */

type NavItem = {
  label: string;
  icon: React.ElementType;
  href: string;
  section?: string;
};

const NAV_ITEMS: NavItem[] = [
  { label: 'Overview', icon: Home, href: '/admin' },
  { label: 'Dashboard', icon: LayoutDashboard, href: '/admin/dashboard' },

  { label: 'Website orders', icon: ShoppingBag, href: '/admin/web-orders', section: 'Sales' },
  { label: 'PayHere reconciliation', icon: CreditCard, href: '/admin/payhere-reconciliation' },
  { label: 'Sales & receipts', icon: ReceiptText, href: '/admin/sales' },
  { label: 'Customers', icon: UserRound, href: '/admin/customers' },
  { label: 'Credit', icon: Wallet, href: '/admin/credit' },

  { label: 'Products', icon: Package, href: '/admin/products', section: 'Inventory' },
  { label: 'Goods received', icon: PackageCheck, href: '/admin/batches' },
  { label: 'Suppliers', icon: Truck, href: '/admin/suppliers' },
  { label: 'Returns', icon: RotateCcw, href: '/admin/returns' },
  { label: 'Stock', icon: Boxes, href: '/admin/inventory' },
  { label: 'Expiry alerts', icon: BellRing, href: '/admin/alerts/expiry' },
  { label: 'Purchase orders', icon: ClipboardList, href: '/admin/purchase-orders' },

  { label: 'Shops', icon: Store, href: '/admin/shops', section: 'Field' },
  { label: 'Routes', icon: RouteIcon, href: '/admin/routes' },

  { label: 'Reports', icon: BarChart3, href: '/admin/reports', section: 'Insights' },

  { label: 'Users', icon: Users, href: '/admin/users', section: 'System' },
  { label: 'Settings', icon: Settings, href: '/admin/settings' },
];

export function Sidebar() {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);

  return (
    <aside className="sticky top-0 h-screen hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex print:hidden">
      <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-5">
        <span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-sm font-bold text-primary-foreground">
          J
        </span>
        <span className="text-h3 font-bold tracking-tight text-sidebar-foreground uppercase">
          JogyLink
        </span>
      </div>

      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map(({ label, icon: Icon, href, section }) => (
          <div key={href}>
            {section ? (
              <p className="mt-5 mb-1 px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {section}
              </p>
            ) : null}
            <Link
              href={href}
              aria-current={isActive(href) ? 'page' : undefined}
              className={
                isActive(href)
                  ? 'mb-0.5 flex items-center gap-3 rounded-md bg-sidebar-primary px-3 py-2 text-body font-semibold text-sidebar-primary-foreground'
                  : 'mb-0.5 flex items-center gap-3 rounded-md px-3 py-2 text-body font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
              {label}
            </Link>
          </div>
        ))}
      </nav>
    </aside>
  );
}
