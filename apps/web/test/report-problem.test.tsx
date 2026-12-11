// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CustomerProblem } from '@jogylink/shared';
import {
  ReportProblem,
  problemStatusText,
  reportMessage,
} from '../app/(shop)/track/[token]/report-problem';
import { parseContactNumber } from '../lib/shop-contact';

const contact = {
  phone: parseContactNumber('0701604400'),
  whatsapp: parseContactNumber('0701604400'),
};

const problem = (over: Partial<CustomerProblem> = {}): CustomerProblem => ({
  reason: 'damaged',
  lines: [{ productName: 'Cashew Fudge 250g', quantity: 1 }],
  resolution: 'refund',
  refundAmount: 495,
  status: 'open',
  createdAt: new Date('2026-12-11T02:00:00Z'),
  ...over,
});

describe('ReportProblem (W7, customer)', () => {
  it('opens WhatsApp with a ready-made message naming the order, and offers a call', () => {
    render(<ReportProblem orderNumber="WO-2026-00006" problems={[]} contact={contact} />);
    const wa = screen.getByRole('link', { name: 'Report a problem on WhatsApp' });
    const url = new URL(wa.getAttribute('href')!);
    expect(url.origin + url.pathname).toBe('https://wa.me/94701604400');
    expect(url.searchParams.get('text')).toBe(reportMessage('WO-2026-00006'));
    expect(url.searchParams.get('text')).toContain('order WO-2026-00006');
    expect(screen.getByRole('link', { name: 'Call 0701604400' })).toHaveAttribute(
      'href',
      expect.stringContaining('tel:'),
    );
    expect(screen.getByText(/within 48 hours of delivery/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'How returns work' })).toHaveAttribute(
      'href',
      '/policies#returns',
    );
    expect(screen.queryByText(/Your reported problem/)).toBeNull();
  });

  it('shows where a reported problem stands', () => {
    render(
      <ReportProblem
        orderNumber="WO-2026-00006"
        problems={[
          problem(),
          problem({
            reason: 'wrong_item',
            resolution: 'replacement',
            refundAmount: null,
            status: 'done',
          }),
        ]}
        contact={contact}
      />,
    );
    const list = screen.getByRole('list', { name: 'Your reported problems' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Damaged: Cashew Fudge 250g × 1');
    expect(items[0]).toHaveTextContent('Refund of Rs 495.00 being arranged');
    expect(items[1]).toHaveTextContent('Wrong item');
    expect(items[1]).toHaveTextContent('Replacement sent');
  });

  it('falls back to the contact page when no number is set', () => {
    render(
      <ReportProblem
        orderNumber="WO-2026-00006"
        problems={[]}
        contact={{ phone: null, whatsapp: null }}
      />,
    );
    expect(screen.getByRole('link', { name: 'Contact us' })).toHaveAttribute('href', '/contact');
  });

  it('words each status for the customer', () => {
    expect(problemStatusText(problem({ status: 'done' }))).toBe('Refund of Rs 495.00 sent');
    expect(problemStatusText(problem({ resolution: 'replacement', refundAmount: null }))).toBe(
      'Replacement being arranged',
    );
  });
});
