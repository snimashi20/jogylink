// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WebOrderPage from '../app/admin/web-orders/[id]/page';
import { apiGetOrNull } from '../lib/server-api';
import { requireUser } from '../lib/session';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('../lib/server-api', () => ({ apiGetOrNull: vi.fn() }));
vi.mock('../lib/session', () => ({ requireUser: vi.fn() }));

const ID = '11111111-1111-4111-8111-111111111111';
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ role: 'owner' } as never);
});

describe('A8 order page (/admin/web-orders/[id])', () => {
  it('loads the order by id and shows it', async () => {
    vi.mocked(apiGetOrNull).mockImplementation(async (_path, parse) =>
      parse({
        id: ID,
        orderNumber: 'WO-2026-00006',
        status: 'packed',
        customerName: 'Nimal Perera',
        phone: '0771234567',
        email: null,
        addressLine: 'No. 12, Temple Road',
        city: 'Galle',
        note: null,
        paymentMethod: 'cod',
        paymentStatus: 'awaiting_collection',
        subtotal: 165,
        deliveryCharge: 350,
        total: 515,
        courierName: null,
        trackingNumber: null,
        courierTrackingUrl: null,
        statusReason: null,
        lines: [
          {
            productId: '22222222-2222-4222-8222-222222222222',
            productName: 'Kalu Dodol 250g',
            quantity: 1,
            unitPrice: 165,
            lineTotal: 165,
          },
        ],
        createdAt: '2026-12-08T16:19:00Z',
        updatedAt: '2026-12-08T16:19:00Z',
      }),
    );
    render(await WebOrderPage(params(ID)));
    expect(apiGetOrNull).toHaveBeenCalledWith(`/web-orders/${ID}`, expect.any(Function));
    expect(screen.getByRole('heading', { level: 1, name: 'Order WO-2026-00006' })).toBeVisible();
  });

  it('is a not-found page for an unknown order or a bad id', async () => {
    vi.mocked(apiGetOrNull).mockResolvedValue(null);
    await expect(WebOrderPage(params(ID))).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(WebOrderPage(params('not-an-id'))).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('shows nothing to a worker', async () => {
    vi.mocked(requireUser).mockResolvedValue({ role: 'worker' } as never);
    expect(await WebOrderPage(params(ID))).toBeNull();
    expect(apiGetOrNull).not.toHaveBeenCalled();
  });
});
