import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuantityStepper } from '../src';

describe('QuantityStepper (C20)', () => {
  it('increments and decrements the controlled quantity by one', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<QuantityStepper value={5} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Increase quantity' }));
    expect(onChange).toHaveBeenLastCalledWith(6);

    rerender(<QuantityStepper value={6} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Decrease quantity' }));
    expect(onChange).toHaveBeenLastCalledWith(5);
  });

  it('does not step below the minimum or above the maximum', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<QuantityStepper value={3} min={3} max={5} onChange={onChange} />);

    const decrease = screen.getByRole('button', { name: 'Decrease quantity' });
    expect(decrease).toHaveAttribute('aria-disabled', 'true');
    await user.click(decrease);
    expect(onChange).not.toHaveBeenCalled();

    rerender(<QuantityStepper value={5} min={3} max={5} onChange={onChange} />);
    const increase = screen.getByRole('button', { name: 'Increase quantity' });
    expect(increase).toHaveAttribute('aria-disabled', 'true');
    await user.click(increase);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('accepts a typed whole number on blur', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<QuantityStepper value={1} onChange={onChange} />);

    const input = screen.getByRole('textbox', { name: 'Quantity' });
    await user.clear(input);
    await user.type(input, '12');

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.tab();
    expect(onChange).toHaveBeenCalledWith(12);
  });

  it('rejects non-whole numbers and announces the error after blur', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<QuantityStepper value={1} onChange={onChange} />);

    const input = screen.getByRole('textbox', { name: 'Quantity' });
    await user.clear(input);
    await user.type(input, '2.5');

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole-number quantity.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('disables the controls and explains the supplied disabled reason', () => {
    render(<QuantityStepper value={2} onChange={vi.fn()} disabledReason="No stock available." />);

    const input = screen.getByRole('textbox', { name: 'Quantity' });
    expect(input).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease quantity' })).toHaveAccessibleDescription(
      'No stock available.',
    );
    expect(screen.getByRole('button', { name: 'Increase quantity' })).toHaveAccessibleDescription(
      'No stock available.',
    );
    expect(screen.getByText('No stock available.', { selector: 'p' })).toBeInTheDocument();
  });
});
