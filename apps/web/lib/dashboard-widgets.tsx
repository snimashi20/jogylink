import type { ReactNode } from 'react';
import type { WidgetIconName } from '../components/widget-icon';
import { WidgetCard } from '../components/widget-card';
import { OutstandingCreditWidget, OverdueAccountsWidget } from './credit-widgets';
import type { DateRange } from './date-range';
import { CashCollectedWidget, TodaysSalesWidget } from '../components/m5-dashboard-widgets';
import { NewWebsiteOrdersWidget } from '../components/m8-widgets';
import { StockValueWidget } from '../components/m2-dashboard-widgets';
import { BelowReorderWidget, ExpiringSoonWidget } from '../components/m3-dashboard-widgets';
import { StockLocationSplitWidget } from '../components/m4-dashboard-widgets';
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
  {
    id: 'expiring-soon',
    title: 'Expiring soon',
    owner: 'M3',
    render: () => <ExpiringSoonWidget />,
  },
  {
    id: 'below-reorder',
    title: 'Below reorder level',
    owner: 'M3',
    render: () => <BelowReorderWidget />,
  },
  {
    id: 'stock-value',
    title: 'Stock value on hand',
    owner: 'M2',
    render: () => <StockValueWidget />,
  },
  {
    id: 'stock-split',
    title: 'Stock: store and lorry',
    owner: 'M4',
    render: () => <StockLocationSplitWidget />,
  },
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
  {
    id: 'new-website-orders',
    title: 'New website orders',
    owner: 'M8',
    render: (range) => <NewWebsiteOrdersWidget range={range} />,
  },
];
