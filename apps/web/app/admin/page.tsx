import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  ClipboardList,
  LayoutDashboard,
  Package,
  PackageCheck,
  RotateCcw,
  Route as RouteIcon,
  ShoppingBag,
  Store,
  Truck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { requireUser } from '../../lib/session';
import { DASHBOARD_WIDGETS } from '../../lib/dashboard-widgets';
import { BUSINESS_TIMEZONE, rangeForPreset, todayIso } from '../../lib/date-range';

export const metadata = { title: 'Overview · JogyLink' };

/** The widgets shown on Home: the numbers the owner checks first thing. */
const HOME_WIDGET_IDS = [
  'todays-sales',
  'cash-collected',
  'outstanding-credit',
  'overdue-accounts',
];

type Shortcut = { label: string; hint: string; href: string; icon: LucideIcon };
const SHORTCUTS: Shortcut[] = [
  {
    label: 'Goods received',
    hint: 'Record a delivery',
    href: '/admin/batches',
    icon: PackageCheck,
  },
  { label: 'Products', hint: 'Prices and items', href: '/admin/products', icon: Package },
  { label: 'Stock', hint: 'What is on hand', href: '/admin/inventory', icon: Boxes },
  {
    label: 'Purchase orders',
    hint: 'Reorder from suppliers',
    href: '/admin/purchase-orders',
    icon: ClipboardList,
  },
  { label: 'Shops', hint: 'Customers and limits', href: '/admin/shops', icon: Store },
  { label: 'Routes', hint: 'Van loading', href: '/admin/routes', icon: RouteIcon },
  { label: 'Credit', hint: 'Who owes what', href: '/admin/credit', icon: Wallet },
  { label: 'Returns', hint: 'Claims and quarantine', href: '/admin/returns', icon: RotateCcw },
  {
    label: 'Website orders',
    hint: 'Online customers',
    href: '/admin/web-orders',
    icon: ShoppingBag,
  },
  { label: 'Suppliers', hint: 'Contacts and terms', href: '/admin/suppliers', icon: Truck },
  { label: 'Reports', hint: 'Download as PDF', href: '/admin/reports', icon: BarChart3 },
  { label: 'Dashboard', hint: 'All the numbers', href: '/admin/dashboard', icon: LayoutDashboard },
];

function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hour12: false,
      timeZone: BUSINESS_TIMEZONE,
    }).format(now),
  );
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default async function AdminHomePage() {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const now = new Date();
  const today = todayIso(now);
  const range = rangeForPreset('today', today);
  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: BUSINESS_TIMEZONE,
  }).format(now);
  const widgets = DASHBOARD_WIDGETS.filter((w) => HOME_WIDGET_IDS.includes(w.id));
  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <section className="relative overflow-hidden rounded-[20px] bg-gradient-to-br from-brand via-[#b8001f] to-[#7d0016] p-7 text-white shadow-level-2 sm:p-10">
        <div
          aria-hidden="true"
          className="absolute -top-16 -right-10 h-64 w-64 rounded-full bg-gold/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="absolute -right-20 -bottom-24 h-72 w-72 rounded-full border-2 border-dashed border-white/15"
        />
        <div
          aria-hidden="true"
          className="absolute right-24 -bottom-32 h-72 w-72 rounded-full border-2 border-dashed border-white/10"
        />
        <p className="relative text-caption font-semibold tracking-wide text-white/80 uppercase">
          {dateLabel}
        </p>
        <h1 className="relative mt-2 text-[34px] leading-tight font-extrabold tracking-tight">
          {greeting(now)}, {firstName}
        </h1>
        <p className="relative mt-2 max-w-xl text-h3 text-white/85">
          Here is where Jogy Products stands today. Pick up where you left off, or jump straight to
          a job below.
        </p>
        <div className="relative mt-6 flex flex-wrap gap-3">
          <Link
            href="/admin/batches"
            className="inline-flex h-11 items-center gap-2 rounded-control bg-white px-5 text-body font-bold text-brand-deep shadow-level-1 transition-colors hover:bg-cream"
          >
            <PackageCheck className="h-5 w-5" aria-hidden="true" />
            Record goods received
          </Link>
          <Link
            href="/admin/dashboard"
            className="inline-flex h-11 items-center gap-2 rounded-control bg-white/15 px-5 text-body font-bold text-white ring-1 ring-white/30 transition-colors hover:bg-white/25"
          >
            Open the dashboard
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section className="mt-8" aria-labelledby="today-heading">
        <div className="flex items-end justify-between gap-3">
          <h2 id="today-heading" className="text-h2 font-bold">
            Today at a glance
          </h2>
          <Link
            href="/admin/dashboard"
            className="text-caption font-semibold text-brand-deep hover:underline"
          >
            See everything
          </Link>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {widgets.map((w) => (
            <div key={w.id} className="contents">
              {w.render(range)}
            </div>
          ))}
        </div>
      </section>

      <section className="mt-10" aria-labelledby="jump-heading">
        <h2 id="jump-heading" className="text-h2 font-bold">
          Jump to
        </h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {SHORTCUTS.map(({ label, hint, href, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="group flex items-center gap-3.5 rounded-card border border-border bg-card p-4 shadow-level-1 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-level-2"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand transition-colors group-hover:bg-brand group-hover:text-white">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-body font-bold text-foreground">{label}</span>
                  <span className="block truncate text-caption text-stone">{hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
