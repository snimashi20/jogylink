// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ExpiryBatchListResponse,
  ExpiryBatchRow,
  ExpirySummaryResponse,
  PurchaseOrderListResponse,
  PurchaseOrderResponse,
  ReorderLine,
  ReorderListResponse,
  StockAlertResponse,
} from '@jogylink/shared';
import { ExpiryAlertsView } from '../app/(admin)/alerts/expiry/expiry-alerts-view';
import { InventoryView } from '../app/(admin)/inventory/inventory-view';
import { PurchaseOrdersView } from '../app/(admin)/purchase-orders/purchase-orders-view';
import { ReorderView } from '../app/(admin)/purchase-orders/reorder/reorder-view';
import * as clientApi from '../lib/client-api';
import { CallFlowError, placeOrderFromCall } from '../lib/reorder-flow';

vi.mock('../lib/client-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/client-api')>('../lib/client-api');
  return { ...actual, callApi: vi.fn() };
});
const callApi = vi.mocked(clientApi.callApi);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TODAY = '2027-03-10';
const SUPPLIER = uuid(900);

beforeEach(() => {
  vi.clearAllMocks();
});

// ---- fixtures ---------------------------------------------------------------------------------

function alert(n: number, extra: Partial<StockAlertResponse> = {}): StockAlertResponse {
  return {
    id: uuid(500 + n),
    type: 'expiry',
    status: 'open',
    productId: uuid(n),
    productName: `Product ${n}`,
    batchId: uuid(600 + n),
    batchCode: `B-${n}`,
    supplierId: null,
    stage: 'act_now',
    details: { expiryDate: '2027-03-25', qtyOnHand: 12 },
    outcome: null,
    outcomeNote: null,
    resolution: null,
    poId: null,
    raisedAt: new Date('2027-03-01T00:00:00Z'),
    actionedAt: null,
    actionedBy: null,
    ...extra,
  };
}

function reorderLine(n: number, name: string): ReorderLine {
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
    supplierId: SUPPLIER,
    supplierName: 'Sunrise Sweets',
    alternatives: [],
  };
}

function po(extra: Partial<PurchaseOrderResponse> = {}): PurchaseOrderResponse {
  return {
    id: uuid(700),
    poNumber: 'PO-2027-00001',
    supplierId: SUPPLIER,
    supplierName: 'Sunrise Sweets',
    status: 'draft',
    alertId: null,
    callLoggedAt: null,
    callOutcome: null,
    callNotes: null,
    agreedTerms: null,
    expectedDate: null,
    overdue: false,
    cancelledReason: null,
    createdAt: new Date('2027-03-10T00:00:00Z'),
    updatedAt: new Date('2027-03-10T00:00:00Z'),
    lines: [
      {
        id: uuid(801),
        productId: uuid(1),
        productName: 'Kalu Dodol',
        orderedQty: 100,
        receivedQty: 0,
        overReceivedQty: 0,
        agreedUnitPrice: null,
        status: 'open',
      },
      {
        id: uuid(802),
        productId: uuid(2),
        productName: 'Aluwa Pack',
        orderedQty: 60,
        receivedQty: 0,
        overReceivedQty: 0,
        agreedUnitPrice: null,
        status: 'open',
      },
    ],
    ...extra,
  };
}

const reorderData: ReorderListResponse = {
  today: TODAY,
  windowDays: 28,
  daysOfHistory: 28,
  groups: [
    {
      supplierId: SUPPLIER,
      supplierName: 'Sunrise Sweets',
      lines: [reorderLine(1, 'Kalu Dodol'), reorderLine(2, 'Aluwa Pack')],
    },
  ],
  unplanned: [],
};

const reorderAlerts = [
  alert(1, { id: uuid(551), type: 'reorder', stage: null, details: {} }),
  alert(2, { id: uuid(552), type: 'reorder', stage: null, details: {} }),
];

const callResult = {
  supplierId: SUPPLIER,
  outcome: 'agreed' as const,
  expectedDate: '2027-03-14',
  notes: null,
  lines: [
    { productId: uuid(1), orderedQty: 100, agreedUnitPrice: 118.5 },
    { productId: uuid(2), orderedQty: 60, agreedUnitPrice: 150 },
  ],
};

// =============================================================================================
// The order-placing flow
// =============================================================================================

describe('placeOrderFromCall', () => {
  it('creates the order, logs the call, then answers the group’s other alerts', async () => {
    const draft = po();
    const confirmed = po({ status: 'confirmed', expectedDate: '2027-03-14' });
    callApi.mockResolvedValueOnce(draft).mockResolvedValueOnce(confirmed).mockResolvedValue({});

    const r = await placeOrderFromCall(callResult, reorderAlerts);

    expect(callApi).toHaveBeenNthCalledWith(1, 'POST', '/purchase-orders', {
      supplierId: SUPPLIER,
      alertId: uuid(551),
      lines: [
        { productId: uuid(1), orderedQty: 100, agreedUnitPrice: 118.5 },
        { productId: uuid(2), orderedQty: 60, agreedUnitPrice: 150 },
      ],
    });
    expect(callApi).toHaveBeenNthCalledWith(
      2,
      'PATCH',
      `/purchase-orders/${draft.id}/call-log`,
      expect.objectContaining({
        outcome: 'agreed',
        expectedDate: '2027-03-14',
        lines: [
          { poLineId: uuid(801), orderedQty: 100, agreedUnitPrice: 118.5 },
          { poLineId: uuid(802), orderedQty: 60, agreedUnitPrice: 150 },
        ],
      }),
    );
    // The API actions the first alert itself; only the second needs an explicit outcome.
    expect(callApi).toHaveBeenNthCalledWith(3, 'POST', `/stock-alerts/${uuid(552)}/outcome`, {
      outcome: 'po_created',
      poId: confirmed.id,
    });
    expect(callApi).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ alertsActioned: 2, alertsNotMarked: 0 });
  });

  it('cannot supply: cancels the order and leaves every alert open', async () => {
    callApi
      .mockResolvedValueOnce(po())
      .mockResolvedValueOnce(po({ status: 'cancelled', callOutcome: 'cannot_supply' }));

    const r = await placeOrderFromCall(
      { ...callResult, outcome: 'cannot_supply', expectedDate: null },
      reorderAlerts,
    );

    expect(callApi).toHaveBeenCalledTimes(2);
    expect(callApi).toHaveBeenLastCalledWith(
      'PATCH',
      expect.any(String),
      expect.objectContaining({ outcome: 'cannot_supply', expectedDate: null, lines: undefined }),
    );
    expect(r).toMatchObject({ alertsActioned: 0 });
  });

  it('a failed call-log keeps the draft, and a retry resumes it instead of making a second order', async () => {
    const draft = po();
    callApi.mockResolvedValueOnce(draft).mockRejectedValueOnce(new Error('Server busy'));

    const failure = await placeOrderFromCall(callResult, reorderAlerts).catch((e) => e);
    expect(failure).toBeInstanceOf(CallFlowError);
    expect(failure.message).toContain('PO-2027-00001');
    expect(failure.purchaseOrder).toEqual(draft);

    callApi.mockClear();
    callApi.mockResolvedValueOnce(po({ status: 'confirmed' })).mockResolvedValue({});
    await placeOrderFromCall(callResult, reorderAlerts, failure.purchaseOrder);
    expect(callApi).not.toHaveBeenCalledWith('POST', '/purchase-orders', expect.anything());
  });

  it('counts alerts that could not be marked instead of failing the order', async () => {
    callApi
      .mockResolvedValueOnce(po())
      .mockResolvedValueOnce(po({ status: 'confirmed' }))
      .mockRejectedValueOnce(new Error('conflict'));
    const r = await placeOrderFromCall(callResult, reorderAlerts);
    expect(r).toMatchObject({ alertsActioned: 1, alertsNotMarked: 1 });
  });
});

// =============================================================================================
// Reorder screen
// =============================================================================================

describe('ReorderView', () => {
  const suppliers = { [SUPPLIER]: { phone: '077-123 4567' } };

  it('shows a call card per supplier, and products without a supplier separately', () => {
    render(
      <ReorderView
        data={{
          ...reorderData,
          groups: [
            ...reorderData.groups,
            {
              supplierId: null,
              supplierName: null,
              lines: [
                { ...reorderLine(3, 'Mystery Toffee'), supplierId: null, supplierName: null },
              ],
            },
          ],
          unplanned: [
            { productId: uuid(9), productName: 'New Biscuit', reason: 'insufficient_history' },
          ],
        }}
        openAlerts={reorderAlerts}
        suppliers={suppliers}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Reorder — Sunrise Sweets' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No supplier recorded' })).toBeInTheDocument();
    expect(screen.getByText(/Mystery Toffee · 42 left/)).toBeInTheDocument();
    expect(screen.getByText('New Biscuit').closest('li')).toHaveTextContent(
      'Not enough sales history',
    );
  });

  it('says so when nothing needs ordering', () => {
    render(<ReorderView data={{ ...reorderData, groups: [] }} openAlerts={[]} />);
    expect(screen.getByRole('heading', { name: 'Nothing to reorder' })).toBeInTheDocument();
  });

  it('with no phone number known, there is no Call button', () => {
    render(<ReorderView data={reorderData} openAlerts={reorderAlerts} />);
    expect(screen.queryByRole('link', { name: /^Call/ })).not.toBeInTheDocument();
  });

  it('a full call: call, log what was agreed, see the confirmed order', async () => {
    callApi
      .mockResolvedValueOnce(po())
      .mockResolvedValueOnce(po({ status: 'confirmed', expectedDate: '2027-03-14' }))
      .mockResolvedValue({});
    render(<ReorderView data={reorderData} openAlerts={reorderAlerts} suppliers={suppliers} />);

    const link = screen.getByRole('link', { name: /Call 077-123 4567/ });
    link.addEventListener('click', (e) => e.preventDefault());
    await userEvent.click(link);
    await userEvent.click(screen.getByRole('radio', { name: 'Agreed' }));
    await userEvent.type(screen.getByLabelText('Agreed price for Kalu Dodol'), '118.5');
    await userEvent.type(screen.getByLabelText('Agreed price for Aluwa Pack'), '150');
    await userEvent.type(screen.getByLabelText('Expected delivery'), '2027-03-14');
    await userEvent.click(screen.getByRole('button', { name: 'Log this call' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Order placed');
    expect(status).toHaveTextContent('PO-2027-00001');
    expect(status).toHaveTextContent('2027-03-14');
  });

  it('shows the failure on the card and keeps the form so the owner can retry', async () => {
    callApi.mockResolvedValueOnce(po()).mockRejectedValueOnce(new Error('Server busy'));
    render(<ReorderView data={reorderData} openAlerts={reorderAlerts} suppliers={suppliers} />);

    const link = screen.getByRole('link', { name: /Call 077-123 4567/ });
    link.addEventListener('click', (e) => e.preventDefault());
    await userEvent.click(link);
    await userEvent.click(screen.getByRole('radio', { name: 'Cannot supply' }));
    await userEvent.click(screen.getByRole('button', { name: 'Log this call' }));

    expect(
      await screen.findByText(/PO-2027-00001 was created, but the call could not be saved/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log this call' })).toBeInTheDocument();
  });
});

// =============================================================================================
// Expiry alerts screen
// =============================================================================================

describe('ExpiryAlertsView', () => {
  it('lists alerts most urgent first, with days left counted from today', () => {
    render(
      <ExpiryAlertsView
        today={TODAY}
        total={2}
        initialAlerts={[
          alert(1, { stage: 'watch', details: { expiryDate: '2027-04-20', qtyOnHand: 5 } }),
          alert(2, { stage: 'blocked', details: { expiryDate: '2027-03-09', qtyOnHand: 3 } }),
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Blocked');
    expect(items[0]).toHaveTextContent('expired yesterday');
    expect(items[0]).toHaveTextContent('Product 2 · batch B-2 · 3 units');
    expect(items[1]).toHaveTextContent('41 days left');
  });

  it('offers only the actions allowed for the stage, and records the decision', async () => {
    callApi.mockResolvedValueOnce({});
    render(
      <ExpiryAlertsView today={TODAY} total={1} initialAlerts={[alert(1, { stage: 'act_now' })]} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Discount / Return' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByRole('radio')).toHaveLength(2); // discount, claim — not write-off
    expect(within(dialog).queryByRole('radio', { name: /Write off/ })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose what you decided');
    expect(callApi).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('radio', { name: /Discount/ }));
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), '20% off');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));

    expect(callApi).toHaveBeenCalledWith('POST', `/stock-alerts/${uuid(501)}/outcome`, {
      outcome: 'discount_decided',
      note: '20% off',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('No batches need a decision', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('decision recorded');
  });

  it('keeps the alert and shows the reason when the API refuses', async () => {
    callApi.mockRejectedValueOnce(new clientApi.ApiError(409, 'This alert is already actioned'));
    render(
      <ExpiryAlertsView today={TODAY} total={1} initialAlerts={[alert(1, { stage: 'watch' })]} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Sell first' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already actioned');
    expect(screen.getAllByRole('listitem', { hidden: true }).length).toBeGreaterThan(0);
  });
});

// =============================================================================================
// Inventory screen
// =============================================================================================

const summary: ExpirySummaryResponse = {
  today: TODAY,
  stages: [
    { stage: 'blocked', batches: 1, units: 4, valueAtCost: 400, batchesWithoutCost: 0 },
    { stage: 'act_now', batches: 2, units: 30, valueAtCost: 1500, batchesWithoutCost: 1 },
    { stage: 'watch', batches: 0, units: 0, valueAtCost: 0, batchesWithoutCost: 0 },
    { stage: 'safe', batches: 9, units: 900, valueAtCost: 45000, batchesWithoutCost: 0 },
  ],
};

function batchRow(n: number, extra: Partial<ExpiryBatchRow> = {}): ExpiryBatchRow {
  return {
    batchId: uuid(600 + n),
    batchCode: `B-${n}`,
    productId: uuid(n),
    productName: `Product ${n}`,
    sku: `SKU-${n}`,
    supplierId: null,
    location: 'STORE',
    expiryDate: '2027-03-25',
    daysRemaining: 15,
    stage: 'watch',
    reason: null,
    qtyOnHand: 40,
    available: 40,
    held: false,
    unitCost: 100,
    valueAtCost: 4000,
    ...extra,
  };
}

const batches = (items: ExpiryBatchRow[]): ExpiryBatchListResponse => ({
  today: TODAY,
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
});

describe('InventoryView (A4)', () => {
  it('shows the four stage totals and each batch with its stage and value at cost', () => {
    render(
      <InventoryView
        summary={summary}
        initialBatches={batches([
          batchRow(1),
          batchRow(2, {
            stage: 'blocked',
            reason: 'non_sellable_location',
            daysRemaining: -3,
            unitCost: null,
            valueAtCost: null,
            qtyOnHand: 5,
            available: 0,
          }),
        ])}
      />,
    );
    expect(screen.getByText('900 units')).toBeInTheDocument();
    expect(
      screen.getByText(/2 batches · Rs 1,500.00 at cost \(1 without cost\)/),
    ).toBeInTheDocument();
    expect(screen.getByText('No batches')).toBeInTheDocument();
    const table = within(screen.getByRole('table'));
    expect(table.getByText('Rs 4,000.00')).toBeInTheDocument();
    expect(table.getByText('No cost yet')).toBeInTheDocument();
    expect(table.getByText('Not in a place that can sell')).toBeInTheDocument();
    expect(table.getByText('0 available')).toBeInTheDocument();
  });

  it('asks the server when a stage is chosen and when searching', async () => {
    callApi.mockResolvedValue(batches([batchRow(2, { stage: 'blocked' })]));
    render(<InventoryView summary={summary} initialBatches={batches([batchRow(1)])} />);

    await userEvent.click(screen.getByRole('button', { name: 'Blocked' }));
    expect(callApi).toHaveBeenLastCalledWith(
      'GET',
      '/expiry/batches?page=1&pageSize=25&stage=blocked',
    );

    await userEvent.type(screen.getByLabelText('Search product, SKU or batch'), 'dodol');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(callApi).toHaveBeenLastCalledWith(
      'GET',
      '/expiry/batches?page=1&pageSize=25&stage=blocked&q=dodol',
    );
  });

  it('tells a new business there is no stock, and a filter with no hits how to clear it', async () => {
    callApi.mockResolvedValue(batches([]));
    render(<InventoryView summary={summary} initialBatches={batches([])} />);
    expect(screen.getByRole('heading', { name: 'No stock recorded yet' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Watch' }));
    expect(
      await screen.findByRole('heading', { name: 'No batches match these filters' }),
    ).toBeInTheDocument();
  });
});

// =============================================================================================
// Purchase orders screen (A11)
// =============================================================================================

const orders = (items: PurchaseOrderResponse[]): PurchaseOrderListResponse => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
});

describe('PurchaseOrdersView (A11)', () => {
  it('lists orders with status, overdue flag, and the total only when every price is agreed', () => {
    const priced = po({
      id: uuid(701),
      poNumber: 'PO-2027-00002',
      status: 'confirmed',
      overdue: true,
      expectedDate: '2027-03-08',
      lines: po().lines.map((l) => ({ ...l, agreedUnitPrice: 10 })),
    });
    render(<PurchaseOrdersView initialOrders={orders([po(), priced])} />);

    const table = within(screen.getByRole('table'));
    expect(table.getByText('Price not agreed')).toBeInTheDocument();
    expect(table.getByText('Rs 1,600.00')).toBeInTheDocument(); // (100 + 60) × 10
    expect(table.getByText('▲ Overdue')).toBeInTheDocument();
    expect(table.getByText('08 Mar 2027')).toBeInTheDocument();
  });

  it('filters by status through the API and shows the lines of an order', async () => {
    callApi.mockResolvedValue(orders([po({ status: 'confirmed' })]));
    render(<PurchaseOrdersView initialOrders={orders([po()])} />);

    await userEvent.click(screen.getByRole('button', { name: 'Confirmed' }));
    expect(callApi).toHaveBeenCalledWith(
      'GET',
      '/purchase-orders?page=1&pageSize=25&status=confirmed',
    );

    const table = within(await screen.findByRole('table'));
    await userEvent.click(table.getByRole('button', { name: 'PO-2027-00001' }));
    expect(table.getByText(/Kalu Dodol: 0 of 100 received/)).toBeInTheDocument();
  });

  it('cancelling needs a reason and sends it', async () => {
    callApi.mockResolvedValue(orders([]));
    render(<PurchaseOrdersView initialOrders={orders([po({ status: 'confirmed' })])} />);

    await userEvent.click(
      within(screen.getByRole('table')).getByRole('button', { name: 'Cancel' }),
    );
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Supplier changed price');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(callApi).toHaveBeenCalledWith('POST', `/purchase-orders/${uuid(700)}/cancel`, {
      reason: 'Supplier changed price',
    });
  });

  it('only offers Close once goods have arrived', () => {
    render(
      <PurchaseOrdersView
        initialOrders={orders([
          po({ status: 'draft' }),
          po({ id: uuid(702), poNumber: 'PO-2027-00003', status: 'received' }),
        ])}
      />,
    );
    expect(
      within(screen.getByRole('table')).getAllByRole('button', { name: 'Close order' }),
    ).toHaveLength(1);
  });

  it('points to the reorder screen when there are no orders yet', () => {
    render(<PurchaseOrdersView initialOrders={orders([])} />);
    expect(screen.getByRole('heading', { name: 'No purchase orders yet' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'What to reorder' })[0]).toHaveAttribute(
      'href',
      '/purchase-orders/reorder',
    );
  });
});
