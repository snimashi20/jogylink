// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { User } from '@jogylink/shared';
import Page from '../app/admin/payhere-reconciliation/page';
import { apiGet } from '../lib/server-api';
import { requireUser } from '../lib/session';

vi.mock('../lib/server-api', () => ({ apiGet: vi.fn() }));
vi.mock('../lib/session', () => ({ requireUser: vi.fn() }));

const owner: User = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Owner',
  username: 'owner',
  role: 'owner',
  active: true,
  createdAt: new Date(),
};
const search = (params: Record<string, string> = {}) => ({ searchParams: Promise.resolve(params) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireUser).mockResolvedValue(owner);
});

it('shows unmatched payments in the default attention view with the gateway references', async () => {
  vi.mocked(apiGet).mockImplementationOnce(async (_path, parse) =>
    parse({
      page: 1,
      pageSize: 25,
      total: 1,
      needingAttention: 1,
      items: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          orderId: 'order-432',
          webOrderId: null,
          orderNumber: null,
          paymentId: 'pay-123',
          statusCode: 2,
          statusMeaning: 'success',
          amount: 550,
          currency: 'LKR',
          statusMessage: null,
          method: null,
          cardNo: null,
          outcome: 'unmatched_order',
          outcomeDetail: 'No matching web order.',
          appliedPaymentStatus: null,
          receivedAt: '2026-12-01T00:00:00Z',
        },
      ],
    }),
  );
  render(await Page(search()));
  expect(apiGet).toHaveBeenCalledWith(
    '/payments/payhere/reconciliation?outcome=attention&page=1',
    expect.any(Function),
  );
  expect(screen.getByRole('link', { name: 'Needs attention (1)' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  for (const value of [
    'order-432',
    'Payment ID pay-123',
    'LKR 550.00',
    'Order not found',
    'No matching web order.',
  ]) {
    expect(screen.getByText(value)).toBeVisible();
  }
});

it('keeps the full log filter when paging and resets the page when switching views', async () => {
  vi.mocked(apiGet).mockResolvedValue({
    items: [],
    page: 3,
    pageSize: 25,
    total: 30,
    needingAttention: 2,
  });
  render(await Page(search({ outcome: 'all', page: '3' })));
  expect(apiGet).toHaveBeenCalledWith(
    '/payments/payhere/reconciliation?outcome=all&page=3',
    expect.any(Function),
  );
  expect(screen.getByRole('link', { name: 'Previous page' })).toHaveAttribute(
    'href',
    '/admin/payhere-reconciliation?outcome=all&page=2',
  );
  expect(screen.getByRole('link', { name: 'Needs attention (2)' })).toHaveAttribute(
    'href',
    '/admin/payhere-reconciliation?outcome=attention&page=1',
  );
  expect(screen.getByText('There are no notifications on this page.')).toBeVisible();
});

it('shows the empty review queue', async () => {
  vi.mocked(apiGet).mockResolvedValue({
    items: [],
    page: 1,
    pageSize: 25,
    total: 0,
    needingAttention: 0,
  });
  render(await Page(search()));
  expect(screen.getByText('No payment notifications need attention.')).toBeVisible();
});

it('does not request reconciliation data for a worker', async () => {
  vi.mocked(requireUser).mockResolvedValue({ ...owner, role: 'worker' });
  expect(await Page(search())).toBeNull();
  expect(apiGet).not.toHaveBeenCalled();
});
