// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ReorderLine, ReorderSupplierGroup, StockAlertResponse } from '@jogylink/shared';
import {
  AlertPanel,
  alertRowFromStockAlert,
  comparisonTone,
  daysLeftText,
  MetricCard,
  StageChip,
  SupplierCallCard,
  telHref,
  type AlertPanelRow,
} from '../components/m3';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TODAY = '2027-03-10';

// =============================================================================================
// Stage chip
// =============================================================================================

describe('StageChip', () => {
  it('always shows the icon AND the words, never colour alone', () => {
    render(<StageChip stage="act_now" daysRemaining={12} />);
    expect(screen.getByText('▲')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Act now — 12 days left')).toBeInTheDocument();
  });

  it('uses dark text on amber (white on amber fails contrast)', () => {
    render(<StageChip stage="watch" />);
    expect(screen.getByText('Watch').parentElement).toHaveClass('bg-watch/20', 'text-charcoal');
  });

  it('says the days in words', () => {
    expect(daysLeftText(84)).toBe('84 days left');
    expect(daysLeftText(1)).toBe('1 day left');
    expect(daysLeftText(0)).toBe('expires today');
    expect(daysLeftText(-1)).toBe('expired yesterday');
    expect(daysLeftText(-5)).toBe('expired 5 days ago');
  });
});

// =============================================================================================
// C7 Metric Card
// =============================================================================================

describe('C7 MetricCard', () => {
  it('shows label, value and detail', () => {
    render(<MetricCard label="Items expiring soon" value="Rs 23,400.00" detail="14 batches" />);
    expect(screen.getByText('Items expiring soon')).toBeInTheDocument();
    expect(screen.getByText('Rs 23,400.00')).toHaveClass('text-h1');
    expect(screen.getByText('14 batches')).toBeInTheDocument();
  });

  it('a rising number that is bad news is an UP arrow in Crimson', () => {
    render(
      <MetricCard
        label="Value expiring"
        value="Rs 23,400.00"
        comparison={{ text: 'Rs 4,200 more than last week', direction: 'up', goodWhen: 'down' }}
      />,
    );
    const line = screen.getByText(/Rs 4,200 more than last week/);
    expect(line).toHaveClass('text-alarm');
    expect(line).toHaveTextContent('↑');
    expect(line).toHaveTextContent('(worse)'); // for screen readers, not colour alone
  });

  it('a falling number that is good news is a DOWN arrow in green', () => {
    expect(comparisonTone({ text: '', direction: 'down', goodWhen: 'down' })).toBe('good');
    expect(comparisonTone({ text: '', direction: 'up', goodWhen: 'up' })).toBe('good');
    expect(comparisonTone({ text: '', direction: 'flat', goodWhen: 'up' })).toBe('neutral');
    expect(comparisonTone({ text: '', direction: 'up' })).toBe('neutral');
  });

  it('links to the full list when asked', () => {
    render(<MetricCard label="Expiring" value="3" href="/alerts/expiry" />);
    expect(screen.getByRole('link', { name: 'View all' })).toHaveAttribute(
      'href',
      '/alerts/expiry',
    );
  });
});

// =============================================================================================
// C8 Alert Panel
// =============================================================================================

const row = (n: number, stage: AlertPanelRow['stage'], days: number | null): AlertPanelRow => ({
  id: uuid(n),
  stage,
  daysRemaining: days,
  raisedAt: new Date('2027-03-01T00:00:00Z'),
  description: `Row ${n}`,
});

describe('C8 AlertPanel', () => {
  it('puts the most urgent first: blocked, act now, watch, then low stock', () => {
    render(
      <AlertPanel
        title="Items expiring soon"
        rows={[
          row(1, 'watch', 30),
          row(2, null, null),
          row(3, 'blocked', -1),
          row(4, 'act_now', 10),
          row(5, 'act_now', 9),
        ]}
      />,
    );
    const items = within(screen.getByRole('region', { name: 'Items expiring soon' })).getAllByRole(
      'listitem',
    );
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Row 3'),
      expect.stringContaining('Row 5'), // act now, fewer days left first
      expect.stringContaining('Row 4'),
      expect.stringContaining('Row 1'),
      expect.stringContaining('Row 2'),
    ]);
    expect(items[4]).toHaveTextContent('Low stock');
  });

  it('shows a few rows and the full count on View all', () => {
    render(
      <AlertPanel
        title="Alerts"
        viewAllHref="/alerts/expiry"
        limit={2}
        rows={[row(1, 'watch', 30), row(2, 'watch', 31), row(3, 'watch', 32)]}
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'View all (3)' })).toHaveAttribute(
      'href',
      '/alerts/expiry',
    );
  });

  it('says so when there is nothing to do', () => {
    render(<AlertPanel title="Alerts" rows={[]} emptyText="No batches need attention." />);
    expect(screen.getByText('No batches need attention.')).toBeInTheDocument();
  });

  it('each row has one direct action', async () => {
    const onClick = vi.fn();
    render(
      <AlertPanel
        title="Alerts"
        rows={[{ ...row(1, 'watch', 30), action: { label: 'Sell first', onClick } }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sell first' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('alertRowFromStockAlert', () => {
  const base: StockAlertResponse = {
    id: uuid(1),
    type: 'expiry',
    status: 'open',
    productId: uuid(2),
    productName: 'Kalu Dodol 250g',
    batchId: uuid(3),
    batchCode: 'KD-250-270320-S',
    supplierId: null,
    stage: 'act_now',
    details: { expiryDate: '2027-03-20', daysRemaining: 15, qtyOnHand: 42 },
    outcome: null,
    outcomeNote: null,
    resolution: null,
    poId: null,
    raisedAt: new Date('2027-03-05T00:00:00Z'),
    actionedAt: null,
    actionedBy: null,
  };

  it('counts days left from today, not from when the alert was raised', () => {
    const r = alertRowFromStockAlert(base, TODAY);
    expect(r.daysRemaining).toBe(10);
    expect(r.description).toBe('Kalu Dodol 250g · batch KD-250-270320-S · 42 units');
  });

  it('labels the action for the stage (spec §9.2)', () => {
    const r = alertRowFromStockAlert(base, TODAY, () => ({ href: '/x' }));
    expect(r.action).toEqual({ label: 'Discount / Return', href: '/x' });
    const watch = alertRowFromStockAlert({ ...base, stage: 'watch' }, TODAY, () => ({}));
    expect(watch.action?.label).toBe('Sell first');
  });

  it('describes a reorder alert by stock left and its reorder point', () => {
    const r = alertRowFromStockAlert(
      {
        ...base,
        type: 'reorder',
        stage: null,
        batchId: null,
        batchCode: null,
        details: { inventoryPosition: 42, reorderPoint: 70 },
      },
      TODAY,
      () => ({ href: '/purchase-orders/reorder' }),
    );
    expect(r).toMatchObject({
      stage: null,
      daysRemaining: null,
      description: 'Kalu Dodol 250g · 42 left (reorder at 70)',
      action: { label: 'Reorder', href: '/purchase-orders/reorder' },
    });
  });
});

// =============================================================================================
// C21 Supplier Call Card
// =============================================================================================

function line(n: number, name: string, extra: Partial<ReorderLine> = {}): ReorderLine {
  return {
    productId: uuid(n),
    productName: name,
    eligibleOnHand: 42,
    confirmedInbound: 0,
    commitments: 0,
    inventoryPosition: 42,
    avgDailySales: 10,
    historyStatus: 'sufficient',
    leadTimeDays: 5,
    safetyStock: 20,
    reorderPoint: 70,
    reorderPointSource: 'computed',
    computedReorderPoint: 70,
    suggestedQty: 100,
    supplierId: uuid(900),
    supplierName: 'Sunrise Sweets (Matara)',
    alternatives: [],
    ...extra,
  };
}

const group: ReorderSupplierGroup = {
  supplierId: uuid(900),
  supplierName: 'Sunrise Sweets (Matara)',
  lines: [
    line(1, 'Kalu Dodol 250g'),
    line(2, 'Aluwa Pack 12', { inventoryPosition: 35, reorderPoint: 60, suggestedQty: 60 }),
  ],
};
const supplier = {
  phone: '077-123 4567',
  deliveryMethod: 'courier' as const,
  leadTimeDays: 5,
  returnTerms: 'Replacement only',
  qualityRating: 4,
};
const NOW = () => new Date('2027-03-10T04:42:00.000Z'); // 10:12 in Colombo

function renderCard(props: Partial<Parameters<typeof SupplierCallCard>[0]> = {}) {
  const onLogCall = vi.fn();
  render(
    <SupplierCallCard
      group={group}
      supplier={supplier}
      today={TODAY}
      onLogCall={onLogCall}
      now={NOW}
      {...props}
    />,
  );
  return onLogCall;
}

/** jsdom cannot follow tel: links; clicking still runs the card's handler. */
async function pressCall() {
  const link = screen.getByRole('link', { name: /Call 077-123 4567/ });
  link.addEventListener('click', (e) => e.preventDefault());
  await userEvent.click(link);
}

describe('C21 SupplierCallCard', () => {
  it('shows the supplier, what is needed, and the suggested quantities', () => {
    renderCard();
    expect(
      screen.getByRole('heading', { name: 'Reorder — Sunrise Sweets (Matara)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('courier')).toBeInTheDocument();
    expect(screen.getByText('4/5')).toBeInTheDocument();
    expect(screen.getByText('42 left (reorder at 70)')).toBeInTheDocument();
    expect(screen.getByLabelText('Order quantity for Kalu Dodol 250g')).toHaveValue(100);
    expect(screen.getByLabelText('Order quantity for Aluwa Pack 12')).toHaveValue(60);
  });

  it('the call is a tel: link and the only red action', () => {
    renderCard();
    const call = screen.getByRole('link', { name: 'Call 077-123 4567' });
    expect(call).toHaveAttribute('href', 'tel:0771234567');
    expect(call).toHaveClass('bg-brand');
    expect(document.querySelectorAll('.bg-brand')).toHaveLength(1);
    expect(telHref('+94 77 123 4567')).toBe('tel:+94771234567');
  });

  it('the result cannot be logged until the call is made', async () => {
    renderCard();
    expect(screen.getByText('(!) Not yet')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Agreed' })).toBeDisabled();

    await pressCall();
    expect(screen.getByText('✓ Called at 10:12')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Agreed' })).toBeEnabled();
  });

  it('agreed needs a delivery date (not in the past) and a price for every item', async () => {
    const onLogCall = renderCard();
    await pressCall();
    await userEvent.click(screen.getByRole('radio', { name: 'Agreed' }));
    await userEvent.click(screen.getByRole('button', { name: 'Log this call' }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Enter the expected delivery date');
    expect(alert).toHaveTextContent('Enter the price agreed for Kalu Dodol 250g');
    expect(alert).toHaveTextContent('Enter the price agreed for Aluwa Pack 12');

    const date = screen.getByLabelText('Expected delivery');
    await userEvent.type(date, '2027-03-09');
    await userEvent.click(screen.getByRole('button', { name: 'Log this call' }));
    expect(screen.getByRole('alert')).toHaveTextContent('in the past');
    expect(onLogCall).not.toHaveBeenCalled();
  });

  it('sends what was agreed: quantities as changed on the call, prices, date, notes', async () => {
    const onLogCall = renderCard();
    await pressCall();
    await userEvent.click(screen.getByRole('radio', { name: 'Partly available' }));
    const qty = screen.getByLabelText('Order quantity for Kalu Dodol 250g');
    await userEvent.clear(qty);
    await userEvent.type(qty, '80');
    await userEvent.type(screen.getByLabelText('Agreed price for Kalu Dodol 250g'), '118.5');
    await userEvent.type(screen.getByLabelText('Agreed price for Aluwa Pack 12'), '150');
    await userEvent.type(screen.getByLabelText('Expected delivery'), '2027-03-14');
    await userEvent.type(screen.getByLabelText('Notes (optional)'), 'Only 80 ready');
    await userEvent.click(screen.getByRole('button', { name: 'Log this call' }));

    expect(onLogCall).toHaveBeenCalledWith({
      supplierId: uuid(900),
      outcome: 'partly_available',
      expectedDate: '2027-03-14',
      notes: 'Only 80 ready',
      lines: [
        { productId: uuid(1), orderedQty: 80, agreedUnitPrice: 118.5 },
        { productId: uuid(2), orderedQty: 60, agreedUnitPrice: 150 },
      ],
    });
  });

  it('cannot supply needs no date or prices', async () => {
    const onLogCall = renderCard();
    await pressCall();
    await userEvent.click(screen.getByRole('radio', { name: 'Cannot supply' }));
    expect(screen.queryByLabelText('Expected delivery')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log this call' }));
    expect(onLogCall).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'cannot_supply', expectedDate: null }),
    );
    expect(
      onLogCall.mock.calls[0]![0].lines.every(
        (l: { agreedUnitPrice: unknown }) => l.agreedUnitPrice === null,
      ),
    ).toBe(true);
  });

  it('without a phone number there is nothing to dial, so nothing can be logged', () => {
    renderCard({ supplier: { ...supplier, phone: null } });
    expect(screen.queryByRole('link', { name: /Call/ })).not.toBeInTheDocument();
    expect(screen.getByText(/No phone number recorded/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Agreed' })).toBeDisabled();
  });

  it('shows the screen’s save error', () => {
    renderCard({ error: 'Could not create the purchase order. Try again.' });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not create the purchase order');
  });
});
