// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaleListResponse, SaleResponse } from '@jogylink/shared';
import { SalesView } from '../app/admin/sales/sales-view';
import * as clientApi from '../lib/client-api';
import { rangeForPreset } from '../lib/date-range';

vi.mock('../lib/client-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/client-api')>('../lib/client-api');
  return { ...actual, callApi: vi.fn() };
});

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/admin/sales',
}));

function sale(over: Partial<SaleResponse> = {}): SaleResponse {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    receiptNo: 'R-2026-0042',
    shopId: '22222222-2222-4222-8222-222222222222',
    shopCode: 'HR-012',
    shopName: 'Rathna Stores',
    shopLocality: 'Horana',
    shopPhone: null,
    routeLabel: 'Route A',
    soldAt: new Date('2026-12-07T04:30:00Z'),
    status: 'completed',
    reversalReason: null,
    reversedAt: null,
    goodsTotal: 1500,
    returnsDeducted: 150,
    netBill: 1350,
    previousBalance: 0,
    totalDue: 1350,
    paidAmount: 350,
    outstandingBalance: 1000,
    paymentType: 'part_cash',
    dueDate: new Date('2026-12-21T00:00:00Z'),
    signatureReceived: true,
    signerName: 'Nimal',
    signaturePhotoUrl: null,
    signatureRefusedReason: null,
    servedById: '33333333-3333-4333-8333-333333333333',
    servedByName: 'Sunil',
    lines: [],
    returns: [],
    ...over,
  } as SaleResponse;
}

function list(items: SaleResponse[], over: Partial<SaleListResponse> = {}): SaleListResponse {
  return { items, page: 1, pageSize: 25, total: items.length, ...over };
}

const RANGE = rangeForPreset('30d', '2026-12-08');

function renderView(sales: SaleListResponse) {
  return render(
    <SalesView sales={sales} range={RANGE} rangeQuery="range=30d" reprintedBy="Owner Nimal" />,
  );
}

beforeEach(() => {
  push.mockClear();
  vi.mocked(clientApi.callApi).mockReset();
});

describe('SalesView (A7)', () => {
  it('lists a sale with the figures the owner reconciles against', () => {
    renderView(list([sale()]));

    const table = within(screen.getByRole('table'));
    const row = table.getByText('R-2026-0042').closest('tr')!;
    expect(within(row).getByText('Rathna Stores')).toBeInTheDocument();
    expect(within(row).getByText('Sunil')).toBeInTheDocument();
    expect(within(row).getByText('Rs 1,350.00')).toBeInTheDocument();
    expect(within(row).getByText('Rs 350.00')).toBeInTheDocument();
    expect(within(row).getByText('Rs 1,000.00')).toBeInTheDocument();
  });

  it('marks a reversed sale, so it is not read as money taken', () => {
    renderView(list([sale({ status: 'reversed', reversalReason: 'Wrong shop' })]));
    expect(within(screen.getByRole('table')).getByText('Reversed')).toBeInTheDocument();
  });

  it('says how many sales the period holds', () => {
    renderView(list([sale()], { total: 1 }));
    expect(screen.getByText(/1 sale in/)).toBeInTheDocument();
  });

  it('explains an empty period instead of showing a bare table', () => {
    renderView(list([], { total: 0 }));
    expect(screen.getByText('No sales in this period')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('keeps the date range in the address when paging', async () => {
    const user = userEvent.setup();
    renderView(list([sale()], { total: 60, page: 1, pageSize: 25 }));

    await user.click(screen.getByRole('button', { name: /next/i }));
    expect(push).toHaveBeenCalledWith('/admin/sales?range=30d&page=2');
  });
});

describe('A7 reprint', () => {
  it('fetches the receipt only when it is opened, then shows it', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi).mockResolvedValue({
      sale: sale(),
      thermalText: 'JOGY PRODUCTS\nReceipt No : R-2026-0042',
    });
    renderView(list([sale()]));

    // Not fetched merely by listing: 25 receipts per page would be a lot of bytes.
    expect(clientApi.callApi).not.toHaveBeenCalled();

    await user.click(
      within(screen.getByRole('table')).getByRole('button', { name: 'View receipt' }),
    );
    expect(clientApi.callApi).toHaveBeenCalledWith(
      'GET',
      '/sales/11111111-1111-4111-8111-111111111111/receipt',
    );
    expect(await screen.findByText(/Receipt No : R-2026-0042/)).toBeInTheDocument();
  });

  it('warns that the printed copy is stamped as a copy', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi).mockResolvedValue({ sale: sale(), thermalText: 'BODY' });
    renderView(list([sale()]));

    await user.click(
      within(screen.getByRole('table')).getByRole('button', { name: 'View receipt' }),
    );
    expect(await screen.findByText(/stamped/)).toBeInTheDocument();
  });

  it('says so, and offers no print, when the receipt cannot be loaded', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi).mockRejectedValue(
      new clientApi.ApiError(500, 'The receipt could not be built'),
    );
    renderView(list([sale()]));

    await user.click(
      within(screen.getByRole('table')).getByRole('button', { name: 'View receipt' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('The receipt could not be built');
    /*
     * The Button keeps a disabled control focusable and marks it with aria-disabled, so the
     * reason can be announced rather than the button simply going dead and unreachable.
     */
    const printButton = screen.getByRole('button', { name: 'Print a copy' });
    expect(printButton).toHaveAttribute('aria-disabled', 'true');
    expect(printButton).toHaveAttribute('title', expect.stringContaining('nothing to print'));
  });

  it('prints an isolated document stamped REPRINT, never the admin page', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi).mockResolvedValue({ sale: sale(), thermalText: 'RECEIPT BODY' });

    const pagePrint = vi.fn();
    window.print = pagePrint;

    renderView(list([sale()]));
    await user.click(
      within(screen.getByRole('table')).getByRole('button', { name: 'View receipt' }),
    );
    await screen.findByText(/RECEIPT BODY/);

    await user.click(screen.getByRole('button', { name: 'Print a copy' }));

    const frame = await waitFor(() => {
      const f = document.querySelector('iframe');
      if (!f) throw new Error('no print frame');
      return f as HTMLIFrameElement;
    });

    const printed = frame.contentDocument?.body.textContent ?? '';
    expect(printed).toContain('RECEIPT BODY');
    expect(printed).toContain('REPRINT — NOT THE ORIGINAL');
    expect(printed).toContain('by Owner Nimal');

    // The page itself must never be the thing printed.
    expect(pagePrint).not.toHaveBeenCalled();
    expect(frame).toHaveAttribute('aria-hidden', 'true');
  });
});
