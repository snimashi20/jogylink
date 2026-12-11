import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SearchBar } from '../src';

function ControlledSearch({ onValue }: { onValue: (v: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <SearchBar
      label="Search suppliers"
      placeholder="Search by code or name"
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
    />
  );
}

describe('SearchBar (C16)', () => {
  it('renders an accessible searchbox and calls onChange while typing', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<ControlledSearch onValue={onValue} />);

    const input = screen.getByRole('searchbox', { name: 'Search suppliers' });
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();

    await user.type(input, 'Kandy');
    expect(input).toHaveValue('Kandy');
    expect(onValue).toHaveBeenLastCalledWith('Kandy');
  });

  it('shows a clear button when populated, clears the value, and returns focus to input', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<ControlledSearch onValue={onValue} />);

    const input = screen.getByRole('searchbox', { name: 'Search suppliers' });
    await user.type(input, 'SUP-001');

    const clear = screen.getByRole('button', { name: 'Clear search' });
    await user.click(clear);

    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  it('hides the clear button when disabled and supports a visible label', () => {
    render(
      <SearchBar label="Filter batches" showLabel value="B-2026" onChange={vi.fn()} disabled />,
    );

    const input = screen.getByRole('searchbox', { name: 'Filter batches' });
    expect(input).toBeDisabled();
    expect(screen.getByText('Filter batches')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });
});
