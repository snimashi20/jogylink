import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterChips } from '../src';

describe('FilterChips (C17)', () => {
  const options = [
    { value: 'all', label: 'All', count: 10 },
    { value: 'doorstep', label: 'Doorstep', count: 6 },
    { value: 'courier', label: 'Courier', count: 4 },
  ] as const;

  it('renders a labelled group with aria-pressed states and counts', () => {
    render(
      <FilterChips
        label="Delivery method"
        showLabel
        options={options}
        value="doorstep"
        onChange={vi.fn()}
      />,
    );

    const group = screen.getByRole('group', { name: 'Delivery method' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /All/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /Doorstep/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /Courier/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('6')).toBeVisible();
  });

  it('calls onChange with the chosen option value and respects disabled options', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <FilterChips
        label="Batch status"
        options={[
          { value: 'all', label: 'All' },
          { value: 'held', label: 'Held' },
          { value: 'archived', label: 'Archived', disabled: true },
        ]}
        value="all"
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Held' }));
    expect(onChange).toHaveBeenCalledWith('held');

    const archived = screen.getByRole('button', { name: 'Archived' });
    expect(archived).toBeDisabled();
    await user.click(archived);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
