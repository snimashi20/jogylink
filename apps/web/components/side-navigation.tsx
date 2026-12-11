'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';

export interface SideNavigationItem {
  href: string;
  label: string;
  icon: ReactNode;
}

export interface SideNavigationProps {
  items: readonly SideNavigationItem[];
  label: string;
  heading?: string;
}

function isCurrentPath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  const normalizedHref = href.endsWith('/') ? href.slice(0, -1) : href;
  return pathname === normalizedHref || pathname.startsWith(`${normalizedHref}/`);
}

/** C22 — charcoal M4 navigation with a compact icon-only tablet layout. */
export function SideNavigation({ items, label, heading }: SideNavigationProps): ReactElement {
  const pathname = usePathname();

  return (
    <aside className="w-full shrink-0 rounded-card bg-sidebar p-3 text-sidebar-foreground md:w-16 md:p-2 lg:w-56 lg:p-3">
      {heading ? (
        <h2 className="mb-2 hidden px-3 text-body font-semibold text-sidebar-foreground lg:block">
          {heading}
        </h2>
      ) : null}
      <nav aria-label={label}>
        <ul className="flex flex-row gap-1 md:flex-col">
          {items.map(({ href, label: itemLabel, icon }) => {
            const current = isCurrentPath(pathname, href);
            return (
              <li key={href} className="min-w-0 flex-1 md:flex-none">
                <Link
                  href={href}
                  aria-current={current ? 'page' : undefined}
                  aria-label={itemLabel}
                  title={itemLabel}
                  className={[
                    'flex min-h-11 items-center gap-3 rounded-control border-l-[3px] px-2 text-body font-semibold',
                    'outline-offset-2 focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                    'justify-center md:justify-center lg:justify-start lg:px-3',
                    current
                      ? 'border-sidebar-primary bg-sidebar-accent text-sidebar-accent-foreground'
                      : 'border-transparent text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  ].join(' ')}
                >
                  <span className="shrink-0" aria-hidden="true">
                    {icon}
                  </span>
                  <span className="md:sr-only lg:not-sr-only">{itemLabel}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
