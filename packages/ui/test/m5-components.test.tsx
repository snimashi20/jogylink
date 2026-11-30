import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BalanceBanner, MoneyDisplay, ProductRow } from '../src';

describe('M5 — Shared UI Components (C3, C4, C5)', () => {
  it('C3 MoneyDisplay formats positive and negative amounts with Rs prefix and Danger Crimson alarm class', () => {
    const { rerender } = render(<MoneyDisplay amount={5000} size="display" />);
    expect(screen.getByText('Rs 5,000.00')).toHaveClass('text-display', 'text-charcoal');

    rerender(<MoneyDisplay amount={-600} />);
    expect(screen.getByText('-Rs 600.00')).toHaveClass('text-alarm');
  });

  it('C4 BalanceBanner shows shop balance and applies Danger Crimson left bar when overdue', () => {
    render(
      <BalanceBanner
        shopName="Nimal Stores"
        shopCode="SH-0142"
        locality="Horana"
        outstandingBalance={2400}
        lastPaidAmount={3000}
        lastPaidDate="22/10/2026"
        overdueDays={2}
      />,
    );

    expect(screen.getByText('Nimal Stores, Horana')).toBeInTheDocument();
    expect(screen.getByText('Rs 2,400.00')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 days overdue');
  });

  it('C5 ProductRow displays batch and 3-signal expiry chip and hard-blocks expired batches', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ProductRow
        productId="p1"
        name="Kalu Dodol 250g"
        wholesalePrice={150}
        batchCode="B-20260815"
        expiryStage="safe"
        daysLeft={84}
        quantity={2}
        onQuantityChange={onChange}
      />,
    );

    expect(screen.getByText(/Safe — 84 days left/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Increase quantity/i }));
    expect(onChange).toHaveBeenCalledWith(3);

    rerender(
      <ProductRow
        productId="p1"
        name="Kalu Dodol 250g"
        wholesalePrice={150}
        batchCode="B-20260815"
        expiryStage="blocked"
        daysLeft={0}
        quantity={0}
        onQuantityChange={onChange}
      />,
    );

    expect(screen.getByText(/Blocked — expired/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Increase quantity/i })).toBeDisabled();
  });
});
