// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TrackPage from '../app/(shop)/track/[token]/page';

const TOKEN = 'a'.repeat(43);

function mockApi(status: number, body?: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body ?? {}), { status })),
  );
}

async function renderPage(token: string) {
  render(await TrackPage({ params: Promise.resolve({ token }) }));
}

const order = {
  orderNumber: 'WO-2026-00042',
  status: 'handed_to_courier',
  paymentMethod: 'cod',
  paymentStatus: 'awaiting_collection',
  total: 680,
  courierName: 'Domex',
  trackingNumber: 'DX123456',
  courierTrackingUrl: 'https://example.com/track/DX123456',
  updatedAt: '2026-12-03T10:30:00.000Z',
};

afterEach(() => vi.unstubAllGlobals());

describe('W7 Track My Order page', () => {
  it('shows the order, its step, payment and courier link', async () => {
    mockApi(200, order);
    await renderPage(TOKEN);
    expect(screen.getByRole('heading', { name: 'Order WO-2026-00042' })).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Order progress' });
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent('With courier');
    expect(screen.getByText(/pay the courier/)).toBeInTheDocument();
    expect(screen.getByText('Rs 680.00')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Track with Domex/ });
    expect(link).toHaveAttribute('href', order.courierTrackingUrl);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('explains an unknown link without calling it an error', async () => {
    mockApi(404);
    await renderPage(TOKEN);
    expect(screen.getByText('We could not find this order')).toBeInTheDocument();
  });

  it('never calls the API with a malformed token', async () => {
    mockApi(200, order);
    await renderPage('not-a-token');
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText('We could not find this order')).toBeInTheDocument();
  });

  it('shows a cancelled order as a banner', async () => {
    mockApi(200, { ...order, status: 'cancelled', courierName: null, trackingNumber: null });
    await renderPage(TOKEN);
    expect(screen.getByRole('status')).toHaveTextContent('This order was cancelled');
    // It could have been stopped at any step, so no step claims to be current.
    const steps = screen.getByRole('list', { name: 'Order progress' });
    expect(steps.querySelector('[aria-current="step"]')).toBeNull();
    expect(screen.queryByText(/^Current:/)).toBeNull();
  });
});

describe('W7 error screen', () => {
  it('shows a calm message and a retry button', async () => {
    const { default: TrackError } = await import('../app/(shop)/track/error');
    const reset = vi.fn();
    render(<TrackError error={new Error('boom')} reset={reset} />);
    expect(screen.getByText('We could not load your order just now')).toBeInTheDocument();
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(reset).toHaveBeenCalled();
  });

  it('treats an API 400 as an error, not as "order not found"', async () => {
    mockApi(400);
    await expect(renderPage(TOKEN)).rejects.toThrow(/400/);
  });
});
