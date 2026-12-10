// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackForm } from '../app/(shop)/track/[token]/feedback-form';
import { FeedbackSection } from '../app/admin/customers/feedback-section';
import { giveFeedback } from '../app/(shop)/track/[token]/actions';

vi.mock('../app/(shop)/track/[token]/actions', () => ({ giveFeedback: vi.fn() }));

const TOKEN = 'A'.repeat(43);

beforeEach(() => vi.mocked(giveFeedback).mockReset());

describe('FeedbackForm (W7, customer)', () => {
  it('asks for a star rating before sending', async () => {
    vi.mocked(giveFeedback).mockResolvedValue({
      ok: false,
      fieldErrors: { rating: 'Choose 1 to 5 stars' },
    });
    render(<FeedbackForm token={TOKEN} canGiveFeedback feedback={null} />);
    await userEvent.click(screen.getByRole('button', { name: 'Send rating' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose 1 to 5 stars');
  });

  it('sends the stars and comment, then thanks the customer', async () => {
    vi.mocked(giveFeedback).mockResolvedValue({ ok: true, rating: 4, comment: 'Fresh' });
    render(<FeedbackForm token={TOKEN} canGiveFeedback feedback={null} />);

    await userEvent.click(screen.getByRole('radio', { name: '4 stars: Good' }));
    await userEvent.type(screen.getByLabelText(/Anything to tell us/), 'Fresh');
    await userEvent.click(screen.getByRole('button', { name: 'Send rating' }));

    expect(giveFeedback).toHaveBeenCalledWith({ token: TOKEN, rating: 4, comment: 'Fresh' });
    expect(
      await screen.findByRole('heading', { name: 'Thank you for your feedback' }),
    ).toBeVisible();
    expect(screen.getByLabelText('4 out of 5 stars')).toBeVisible();
  });

  it('shows the API message when the order was already rated', async () => {
    vi.mocked(giveFeedback).mockResolvedValue({
      ok: false,
      fieldErrors: {},
      message: 'You have already rated this order. Thank you!',
    });
    render(<FeedbackForm token={TOKEN} canGiveFeedback feedback={null} />);
    await userEvent.click(screen.getByRole('radio', { name: '5 stars: Excellent' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send rating' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already rated/);
  });

  it('shows the rating already given, and nothing before delivery', () => {
    const { rerender } = render(
      <FeedbackForm
        token={TOKEN}
        canGiveFeedback={false}
        feedback={{ rating: 5, comment: null }}
      />,
    );
    expect(screen.getByLabelText('5 out of 5 stars')).toBeVisible();
    rerender(<FeedbackForm token={TOKEN} canGiveFeedback={false} feedback={null} />);
    expect(screen.queryByRole('heading', { name: /How was your order/ })).toBeNull();
  });
});

describe('FeedbackSection (owner)', () => {
  const data = {
    averageRating: 3.5,
    ratedOrders: 2,
    deliveredOrders: 4,
    starCounts: [0, 1, 0, 0, 1],
    recent: [
      {
        orderNumber: 'WO-2026-00007',
        customerName: 'Saman Silva',
        phone: '0712345678',
        rating: 2,
        comment: 'Box was crushed',
        createdAt: new Date('2026-12-10T08:00:00Z'),
      },
      {
        orderNumber: 'WO-2026-00006',
        customerName: 'Nimal Perera',
        phone: '0771234567',
        rating: 5,
        comment: null,
        createdAt: new Date('2026-12-09T08:00:00Z'),
      },
    ],
  };

  it('shows the average, response rate and star counts', () => {
    render(<FeedbackSection data={data} />);
    expect(screen.getByText('3.5 / 5')).toBeVisible();
    expect(screen.getByText('50% of 4 delivered')).toBeVisible();
    const stars = screen.getByRole('list', { name: 'Ratings by stars' });
    expect(within(stars).getByText('2 stars').nextSibling).toHaveTextContent('1');
  });

  it('marks a low rating so the owner calls the customer', () => {
    render(<FeedbackSection data={data} />);
    const items = within(screen.getByRole('list', { name: 'Latest feedback' })).getAllByRole(
      'listitem',
    );
    expect(items[0]).toHaveTextContent('Call this customer');
    expect(items[0]).toHaveTextContent('Box was crushed');
    expect(within(items[0]!).getByRole('link', { name: '0712345678' })).toHaveAttribute(
      'href',
      'tel:0712345678',
    );
    expect(items[1]).not.toHaveTextContent('Call this customer');
  });

  it('says when there are no ratings yet', () => {
    render(
      <FeedbackSection
        data={{
          ...data,
          averageRating: 0,
          ratedOrders: 0,
          starCounts: [0, 0, 0, 0, 0],
          recent: [],
        }}
      />,
    );
    expect(screen.getByText(/No ratings yet/)).toBeVisible();
  });
});
