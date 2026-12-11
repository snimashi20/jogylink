'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Bell, ChevronDown, UserRound } from 'lucide-react';
import { useState } from 'react';

/**
 * The top bar, matching OneShop POS's TopHeader: page title on the left, bell and a user
 * dropdown on the right, on a white strip. Replaces the full-width red band — the brand red
 * now lives in the sidebar's active row and the primary buttons, per the UI Design Guide's
 * "one primary red per screen" rule.
 */

const PAGE_TITLES: Record<string, string> = {
  '/admin': 'Overview',
  '/admin/dashboard': 'Dashboard',
  '/admin/products': 'Products',
  '/admin/returns': 'Returns',
  '/admin/returns/claims': 'Supplier claims',
  '/admin/credit': 'Credit',
  '/admin/web-orders': 'Website orders',
  '/admin/payhere-reconciliation': 'PayHere reconciliation',
  '/admin/customers': 'Customers',
  '/admin/shops': 'Shops',
  '/admin/routes': 'Routes',
  '/admin/reports': 'Reports',
  '/admin/users': 'Users',
  '/admin/settings': 'Settings',
  '/admin/profile': 'My profile',
};

function titleFor(pathname: string): string {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  const match = Object.keys(PAGE_TITLES)
    .filter((p) => p !== '/admin' && pathname.startsWith(p))
    .sort((a, b) => b.length - a.length)[0];
  return match ? (PAGE_TITLES[match] ?? 'JogyLink') : 'JogyLink';
}

export function TopHeader({
  user,
  signOut,
}: {
  user: { name: string; role: string };
  signOut: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const initials = user.name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-card px-6 print:hidden">
      <h1 className="text-h2 font-bold text-foreground">{titleFor(pathname)}</h1>

      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Notifications"
          className="relative rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Bell className="h-5 w-5" aria-hidden />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-haspopup="menu"
            className="flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-muted"
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-primary text-caption font-bold text-primary-foreground">
              {initials}
            </span>
            <span className="hidden text-left sm:block">
              <span className="block text-caption font-semibold text-foreground">{user.name}</span>
              <span className="block text-[11px] text-muted-foreground">{user.role}</span>
            </span>
            <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
          </button>

          {open ? (
            <div
              role="menu"
              className="absolute right-0 z-20 mt-2 w-48 rounded-lg border border-border bg-popover p-2 shadow-level-2"
            >
              <p className="px-2 pb-2 text-caption text-muted-foreground">
                Signed in as <span className="font-semibold text-foreground">{user.name}</span>
              </p>
              <Link
                href="/admin/profile"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="mb-2 flex items-center gap-2 rounded-md px-2 py-2 text-body font-semibold text-foreground hover:bg-muted"
              >
                <UserRound className="h-4 w-4" aria-hidden />
                My profile
              </Link>
              {signOut}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
