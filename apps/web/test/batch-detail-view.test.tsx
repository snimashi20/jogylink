// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchResponse } from '@jogylink/shared';
import { BatchDetailView } from '../app/(admin)/batches/[id]/batch-detail-view';
import * as clientApi from '../lib/client-api';

vi.mock('../lib/client-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/client-api')>('../lib/client-api');
  return { ...actual, callApi: vi.fn() };
});

const BATCH: BatchResponse = {
  id: '33333333-3333-4333-8333-333333333333',
  batchCode: 'B-20261207-001',
  productId: '11111111-1111-4111-8111-111111111111',
  productName: 'Chilli Powder',
  sku: 'CP-1KG',
  unitType: 'weight',
  supplierId: '22222222-2222-4222-8222-222222222222',
  supplierName: 'Ruhunu Spice Mill',
  supplierCode: 'SUP-002',
  qtyReceived: 25,
  purchasePrice: 650,
  productionDate: '2026-12-01',
  expiryDate: '2027-06-01',
  held: false,
  notes: 'Initial intake',
  receivedAt: new Date('2026-12-07T08:00:00.000Z'),
  recordedBy: '44444444-4444-4444-8444-444444444444',
  createdAt: new Date('2026-12-07T08:00:00.000Z'),
  updatedAt: new Date('2026-12-07T08:00:00.000Z'),
};

describe('BatchDetailView (A3 detail)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('toggles batch hold status with confirmation and updates batch notes', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi)
      .mockResolvedValueOnce({ ...BATCH, held: true })
      .mockResolvedValueOnce({ ...BATCH, held: true, notes: 'Moisture check pending' });

    render(<BatchDetailView initialBatch={BATCH} />);

    expect(screen.getByRole('heading', { name: 'B-20261207-001' })).toBeVisible();
    expect(screen.getByText('25 kg')).toBeVisible();
    expect(screen.getByText('Rs 650.00')).toBeVisible();
    expect(screen.getByText('Available')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Hold batch' }));
    const confirm = screen.getByRole('dialog');
    expect(within(confirm).getByRole('heading', { name: 'Hold B-20261207-001?' })).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Hold' }));

    await waitFor(() =>
      expect(clientApi.callApi).toHaveBeenCalledWith('PATCH', `/batches/${BATCH.id}`, {
        held: true,
      }),
    );
    expect(await screen.findByText('Held')).toBeVisible();

    const notesBox = screen.getByLabelText('Notes');
    await user.clear(notesBox);
    await user.type(notesBox, 'Moisture check pending');
    await user.click(screen.getByRole('button', { name: 'Save notes' }));

    await waitFor(() =>
      expect(clientApi.callApi).toHaveBeenCalledWith('PATCH', `/batches/${BATCH.id}`, {
        notes: 'Moisture check pending',
      }),
    );
    expect(await screen.findByText('Batch notes saved.')).toBeVisible();
  });
});
