import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button, DataTable, type DataTableColumn } from '../src';

interface ShopRow {
  id: string;
  name: string;
}

describe('DataTable (C6) responsive cards', () => {
  it('renders row cards for the small-screen layout and accounts for duplicate cell controls', () => {
    const columns: DataTableColumn<ShopRow>[] = [
      { id: 'name', header: 'Shop', cell: (shop) => shop.name },
      {
        id: 'actions',
        header: 'Actions',
        cell: (shop) => <Button aria-label={`Edit ${shop.name}`}>Edit</Button>,
      },
    ];

    const { container } = render(
      <DataTable
        caption="Shops"
        columns={columns}
        rows={[{ id: 'shop-1', name: 'Corner Shop' }]}
        getRowKey={(shop) => shop.id}
      />,
    );

    const cards = screen.getByRole('list', { name: 'Shops' });
    const card = within(cards).getByRole('listitem');
    expect(cards.parentElement).toHaveClass('md:hidden');
    expect(within(card).getByText('Corner Shop')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Edit Corner Shop' })).toBeInTheDocument();

    const table = container.querySelector('table');
    expect(table?.parentElement).toHaveClass('hidden', 'md:block');
    // JSDOM does not apply Tailwind breakpoints, so both responsive copies exist in its DOM.
    expect(screen.getAllByRole('button', { name: 'Edit Corner Shop' })).toHaveLength(2);
  });
});
