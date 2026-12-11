'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/dashboard', label: 'Dashboard' },
  { href: '/admin/products', label: 'Products' },
  { href: '/admin/credit', label: 'Credit' },
  { href: '/admin/returns', label: 'Returns' },
  { href: '/admin/web-orders', label: 'Website orders' },
  { href: '/admin/reports', label: 'Reports' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/settings', label: 'Settings' },
] as const;

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-1">
      {LINKS.map(({ href, label }) => {
        const current = href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={
              current
                ? 'rounded-control bg-white px-3 py-1.5 text-body font-semibold text-brand'
                : 'rounded-control px-3 py-1.5 text-body font-semibold text-white hover:bg-brand-deep'
            }
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
