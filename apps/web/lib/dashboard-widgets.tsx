import type { ReactNode } from 'react';
import type { WidgetIconName } from '../components/widget-icon';
import { WidgetCard } from '../components/widget-card';
import type { DateRange } from './date-range';
import { CashCollectedWidget, TodaysSalesWidget } from '../components/m5-dashboard-widgets';

/**
 * THE DASHBOARD (A1) AND REPORTS (A12) SHARE THIS PATTERN. To add your widget:
 *   1. Build an async server component that fetches your numbers and renders a <WidgetCard>.
 *      Catch your own errors and return <WidgetCard state="error"> so one failure cannot
 *      take down the whole page.
 *   2. Replace your placeholder entry below with  render: (range) => <MyWidget range={range} />
 * The frame (grid, date range, page) is M1's and should not need changes.
 */
export interface DashboardWidget {
  id: string;
  title: string;
  owner: string;
  render: (range: DateRange) => ReactNode;
}

type Tone = 'brand' | 'safe' | 'watch' | 'act' | 'alarm' | 'info';

const comingSoon = (
  id: string,
  title: string,
  owner: string,
  icon: WidgetIconName,
  tone: Tone = 'brand',
): DashboardWidget => ({
  id,
  title,
  owner,
  render: () => (
    <WidgetCard title={title} owner={owner} icon={icon} tone={tone} state="not-built" />
  ),
});

export const DASHBOARD_WIDGETS: DashboardWidget[] = [
  {
    id: 'todays-sales',
    title: "Today's sales",
    owner: 'M5',
    render: (range) => <TodaysSalesWidget range={range} />,
  },
  {
    id: 'cash-collected',
    title: 'Cash collected',
    owner: 'M5',
    render: (range) => <CashCollectedWidget range={range} />,
  },
  comingSoon('expiring-soon', 'Expiring soon', 'M3', 'calendar-clock', 'act'),
  comingSoon('below-reorder', 'Below reorder level', 'M3', 'package-search', 'watch'),
  comingSoon('stock-value', 'Stock value on hand', 'M2', 'boxes', 'info'),
  comingSoon('stock-split', 'Stock: store and van', 'M4', 'truck', 'info'),
  comingSoon('outstanding-credit', 'Outstanding credit', 'M6', 'credit-card', 'brand'),
  comingSoon('overdue-accounts', 'Overdue accounts', 'M6', 'alert-triangle', 'alarm'),
  comingSoon('returns-awaiting-claim', 'Returns awaiting claim', 'M7', 'undo', 'watch'),
  comingSoon('quarantine-value', 'Value in quarantine', 'M7', 'shield-alert', 'alarm'),
];
