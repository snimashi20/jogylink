import type { ReactNode } from 'react';
import { WidgetCard } from '../components/widget-card';
import { CreditAgeingSection } from './credit-widgets';
import type { DateRange } from './date-range';
import { PurchaseBySupplierSection } from '../components/m2-report-section';
import { SellersAndProfitSection } from '../components/m5-report-section';
import { ChannelProfitSection } from '../components/m8-widgets';
import { UnrecoveredClaimsSection } from '../components/returns-widgets';

/** Same idea as dashboard-widgets.tsx: each member replaces their placeholder with a real section. */
export interface ReportSection {
  id: string;
  title: string;
  owner: string;
  render: (range: DateRange) => ReactNode;
}

const comingSoon = (id: string, title: string, owner: string): ReportSection => ({
  id,
  title,
  owner,
  render: () => <WidgetCard title={title} owner={owner} state="not-built" wide />,
});

export const REPORT_SECTIONS: ReportSection[] = [
  {
    id: 'purchase-by-supplier',
    title: 'Purchase cost by supplier',
    owner: 'M2',
    render: (range) => <PurchaseBySupplierSection range={range} />,
  },
  comingSoon('wastage', 'Wastage and seasonal comparison', 'M3'),
  comingSoon('route-performance', 'Route performance', 'M4'),
  {
    id: 'sellers-and-profit',
    title: 'Best and worst sellers, profit per product',
    owner: 'M5',
    render: (range) => <SellersAndProfitSection range={range} />,
  },
  {
    id: 'credit-ageing',
    title: 'Credit ageing',
    owner: 'M6',
    render: () => <CreditAgeingSection />,
  },
  {
    id: 'unrecovered-claims',
    title: 'Loss from unrecovered claims',
    owner: 'M7',
    render: (range) => <UnrecoveredClaimsSection range={range} />,
  },
  {
    id: 'channel-profit',
    title: 'Profit split by channel',
    owner: 'M8',
    render: (range) => <ChannelProfitSection range={range} />,
  },
];
