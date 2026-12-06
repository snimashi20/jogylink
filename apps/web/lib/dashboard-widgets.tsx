import type { ReactNode } from 'react';
import { WidgetCard } from '../components/widget-card';
import { OutstandingCreditWidget, OverdueAccountsWidget } from './credit-widgets';
import type { DateRange } from './date-range';
import { CashCollectedWidget, TodaysSalesWidget } from '../components/m5-dashboard-widgets';
import { QuarantineValueWidget, ReturnsAwaitingClaimWidget } from '../components/returns-widgets';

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

const comingSoon = (id: string, title: string, owner: string): DashboardWidget => ({
  id,
  title,
  owner,
  render: () => <WidgetCard title={title} owner={owner} state="not-built" />,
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
  comingSoon('expiring-soon', 'Expiring soon', 'M3'),
  comingSoon('below-reorder', 'Below reorder level', 'M3'),
  comingSoon('stock-value', 'Stock value on hand', 'M2'),
  comingSoon('stock-split', 'Stock: store and van', 'M4'),
  {
    id: 'outstanding-credit',
    title: 'Outstanding credit',
    owner: 'M6',
    render: () => <OutstandingCreditWidget />,
  },
  {
    id: 'overdue-accounts',
    title: 'Overdue accounts',
    owner: 'M6',
    render: () => <OverdueAccountsWidget />,
  },
  {
    id: 'returns-awaiting-claim',
    title: 'Returns awaiting claim',
    owner: 'M7',
    render: () => <ReturnsAwaitingClaimWidget />,
  },
  {
    id: 'quarantine-value',
    title: 'Value in quarantine',
    owner: 'M7',
    render: () => <QuarantineValueWidget />,
  },
];
