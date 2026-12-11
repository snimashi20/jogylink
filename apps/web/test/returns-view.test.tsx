// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReturnResponse, SupplierClaimGroup, SupplierClaimResponse } from '@jogylink/shared';
import { ClaimsView } from '../app/admin/returns/claims/claims-view';
import { ReturnsView } from '../app/admin/returns/returns-view';
import * as clientApi from '../lib/client-api';

vi.mock('../lib/client-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/client-api')>('../lib/client-api');
  return { ...actual, callApi: vi.fn() };
});

const SAMPLE_RETURN: ReturnResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  shopId: '22222222-2222-4222-8222-222222222222',
  shopName: 'Rathna Stores',
  productId: '33333333-3333-4333-8333-333333333333',
  productName: 'Kalu Dodol 12-pack',
  batchId: null,
  supplierId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  supplierName: 'Ruhunu Sweet Producers',
  saleUuid: null,
  saleLineNo: null,
  returnUnit: 'piece',
  qtyReturned: 5,
  unitsPerPack: 12,
  isPartial: true,
  creditAmount: 104.17,
  unitCostSnapshot: null,
  isCostEstimated: true,
  reason: 'damaged',
  note: 'Torn wrapper corner',
  photoUrl: 'https://res.cloudinary.com/jogy/image/upload/v1/jogylink/returns/return_1.jpg',
  photoSha256: 'a'.repeat(64),
  signatureReceived: true,
  signerName: 'Nimal Perera',
  signatureRefusedReason: null,
  returnedAt: new Date('2026-12-04T08:00:00.000Z'),
  receivedAt: new Date('2026-12-04T08:45:00.000Z'),
  claimId: null,
  claimStatus: 'awaiting',
  quarantineActive: true,
};

describe('ReturnsView (A10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(clientApi.callApi).mockImplementation(async (_method, path) => {
      if (path === '/returns/claims') return [];
      return { items: [], page: 1, pageSize: 25, total: 0 };
    });
  });

  it('renders C12 EmptyState when no returns exist yet', () => {
    render(<ReturnsView initialReturns={{ items: [], page: 1, pageSize: 25, total: 0 }} />);
    expect(screen.getByRole('heading', { name: 'No returns recorded yet' })).toBeVisible();
  });

  it('queries the server when filtering, shows signer details, and opens the verified photo modal', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi).mockImplementation(async (_method, path) => {
      if (path === '/returns/claims') return [];
      if (String(path).includes('reason=expired')) {
        return { items: [], page: 1, pageSize: 25, total: 0 };
      }
      return { items: [SAMPLE_RETURN], page: 1, pageSize: 25, total: 1 };
    });

    render(
      <ReturnsView initialReturns={{ items: [SAMPLE_RETURN], page: 1, pageSize: 25, total: 1 }} />,
    );

    expect(screen.getAllByText(/5 \/ 12 pcs \(partial\)/)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/Signed by: Nimal Perera/)[0]).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Expired' }));
    expect(clientApi.callApi).toHaveBeenCalledWith(
      'GET',
      '/returns?page=1&pageSize=25&reason=expired',
    );
    expect(screen.getByRole('heading', { name: 'No returns match these filters' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(clientApi.callApi).toHaveBeenCalledWith('GET', '/returns?page=1&pageSize=25');

    await user.click(screen.getAllByRole('button', { name: 'View photo' })[0]!);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(new RegExp('a'.repeat(24)))).toBeInTheDocument();
  });

  it('shows the saved part amount again, not the full claim cost', async () => {
    const user = userEvent.setup();
    const row: ReturnResponse = {
      ...SAMPLE_RETURN,
      claimId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      claimStatus: 'partial',
      creditAmount: 270,
      unitCostSnapshot: 270,
      isCostEstimated: false,
    };
    const claim: SupplierClaimResponse = {
      id: row.claimId!,
      supplierId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      supplierName: 'Ruhunu Sweet Producers',
      status: 'partial',
      totalClaimedCost: 270,
      isCostEstimated: false,
      recoveredAmount: 100,
      lossAmount: 170,
      triggerReason: 'manual',
      outcomeNote: 'Supplier paid half',
      claimedAt: new Date('2026-12-04T10:00:00.000Z'),
      resolvedAt: new Date('2026-12-04T11:00:00.000Z'),
      returnCount: 1,
    };
    vi.mocked(clientApi.callApi).mockImplementation(async (_method, path) => {
      if (path === '/returns/claims') return [claim];
      return { items: [row], page: 1, pageSize: 25, total: 1 };
    });

    render(<ReturnsView initialReturns={{ items: [row], page: 1, pageSize: 25, total: 1 }} />);

    expect((await screen.findAllByText('Got Rs 100.00 of Rs 270.00')).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('button', { name: 'Change result' })[0]!);
    expect(screen.getByRole('textbox', { name: /Amount the supplier paid/ })).toHaveValue('100.00');
  });
});

describe('ClaimsView (Supplier Claims & Outcomes)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows unlinked M2 waiting banner, creates a triggered claim, and resolves it with live net loss', async () => {
    const user = userEvent.setup();
    const group: SupplierClaimGroup = {
      supplierId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      supplierName: 'Ruhunu Sweet Producers',
      returnCount: 3,
      totalClaimCost: 5200,
      isCostEstimated: true,
      oldestReturnAt: new Date('2026-11-18T08:00:00.000Z'),
      oldestReturnDays: 16,
      triggered: true,
      triggerReasons: ['value', 'age'],
      returnIds: ['11111111-1111-4111-8111-111111111111'],
    };

    const createdClaim: SupplierClaimResponse = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      supplierId: group.supplierId,
      supplierName: group.supplierName,
      status: 'claimed',
      totalClaimedCost: 5200,
      isCostEstimated: true,
      recoveredAmount: 0,
      lossAmount: 0,
      triggerReason: 'value',
      outcomeNote: null,
      claimedAt: new Date('2026-12-04T10:00:00.000Z'),
      resolvedAt: null,
      returnCount: 3,
    };

    const resolvedClaim: SupplierClaimResponse = {
      ...createdClaim,
      status: 'partial',
      recoveredAmount: 3000,
      lossAmount: 2200,
      outcomeNote: 'Producer replaced Rs 3,000 of dodol packs',
      resolvedAt: new Date('2026-12-04T11:00:00.000Z'),
    };

    vi.mocked(clientApi.callApi)
      .mockResolvedValueOnce(createdClaim)
      .mockResolvedValueOnce(resolvedClaim);

    render(
      <ClaimsView
        initialOverview={{
          groups: [group],
          unlinkedReturnCount: 2,
          unlinkedClaimCost: 450,
        }}
        initialClaims={[]}
      />,
    );

    expect(screen.queryByText(/Waiting for supplier data/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Call supplier now/i)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Log supplier claim' }));
    expect(clientApi.callApi).toHaveBeenCalledWith('POST', '/returns/claims', {
      supplierId: group.supplierId,
      returnIds: group.returnIds,
      triggerReason: 'value',
    });

    await user.click(screen.getAllByRole('button', { name: 'Record outcome' })[0]!);
    const dialog = screen.getByRole('dialog');

    await user.click(within(dialog).getByRole('radio', { name: 'Partial recovery' }));
    const recoveredInput = within(dialog).getByLabelText(/Recovered value/i);
    await user.clear(recoveredInput);
    await user.type(recoveredInput, '3000');

    expect(within(dialog).getByText('Rs 2,200.00')).toBeVisible();

    await user.type(
      within(dialog).getByLabelText(/Call outcome note/i),
      'Producer replaced Rs 3,000 of dodol packs',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save outcome' }));

    expect(clientApi.callApi).toHaveBeenCalledWith(
      'PATCH',
      `/returns/claims/${createdClaim.id}/resolve`,
      {
        status: 'partial',
        recoveredAmount: 3000,
        outcomeNote: 'Producer replaced Rs 3,000 of dodol packs',
      },
    );
    expect(screen.getAllByText('Rs 2,200.00').length).toBeGreaterThan(0);
  });
});
