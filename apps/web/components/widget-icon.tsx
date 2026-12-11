'use client';

import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  Coins,
  CreditCard,
  PackageSearch,
  Receipt,
  ShieldAlert,
  ShoppingBag,
  Truck,
  Undo2,
} from 'lucide-react';

/*
 * Why a name and not the component itself:
 *
 * lucide-react ships every icon with a "use client" directive, so an icon is a CLIENT
 * reference. Passing one as a prop out of a server module (lib/dashboard-widgets.tsx) means
 * React has to serialise that reference across the RSC boundary, and it fails with
 *   Could not find the module ".../lucide-react/dist/esm/Icon.mjs#default"
 *   in the React Client Manifest
 * which 500s the whole page. Keeping the import inside this client component and passing a
 * plain string across the boundary avoids the problem entirely.
 */

const ICONS = {
  receipt: Receipt,
  coins: Coins,
  'calendar-clock': CalendarClock,
  'package-search': PackageSearch,
  boxes: Boxes,
  truck: Truck,
  'credit-card': CreditCard,
  'alert-triangle': AlertTriangle,
  undo: Undo2,
  'shield-alert': ShieldAlert,
  'shopping-bag': ShoppingBag,
} as const;

export type WidgetIconName = keyof typeof ICONS;

export function WidgetIcon({ name, className }: { name: WidgetIconName; className?: string }) {
  const Icon = ICONS[name];
  return <Icon className={className} aria-hidden />;
}
