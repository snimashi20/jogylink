// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { WebCustomer, WebCustomerListResponse } from '@jogylink/shared';
import { CustomersView } from '../app/admin/customers/customers-view';

const customer = (over: Partial<WebCustomer> = {}): WebCustomer => ({
  phone: '0771234567',
  name: 'Nimal Perera',
  city: 'Galle',
  email: null,
  orders: 2,
  totalSpent: 495,
  firstOrderAt: new Date('2026-12-06T11:44:00Z'),
  lastOrderAt: new Date('2026-12-08T16:19:00Z'),
  repeat: true,
  ...over,
});

const data = (customers: WebCustomer[]): WebCustomerListResponse => ({
  customers,
  totalCustomers: customers.length,
  repeatCustomers: customers.filter((c) => c.repeat).length,
  repeatRatePercent: 50,
  averageSpent: 330,
});

describe('CustomersView (M8 CRM)', () => {
  const both = data([
    customer(),
    customer({
      phone: '0712345678',
      name: 'Saman Silva',
      city: 'Matara',
      orders: 1,
      totalSpent: 165,
      repeat: false,
    }),
  ]);

  it('shows the summary and one row per customer with orders, spend and type', () => {
    render(<CustomersView data={both} />);
    const summary = screen.getByRole('region', { name: 'Customer summary' });
    expect(within(summary).getByText('50.0%')).toBeVisible();
    expect(within(summary).getByText('Rs 330.00')).toBeVisible();

    const nimal = screen.getByRole('row', { name: /Nimal Perera/ });
    expect(within(nimal).getByText('Rs 495.00')).toBeVisible();
    expect(within(nimal).getByText('Repeat')).toBeVisible();
    expect(within(nimal).getByRole('link', { name: '0771234567' })).toHaveAttribute(
      'href',
      'tel:0771234567',
    );
    expect(within(screen.getByRole('row', { name: /Saman Silva/ })).getByText('New')).toBeVisible();
  });

  it('can show repeat customers only', async () => {
    render(<CustomersView data={both} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show repeat customers only' }));
    expect(screen.getByRole('row', { name: /Nimal Perera/ })).toBeVisible();
    expect(screen.queryByRole('row', { name: /Saman Silva/ })).toBeNull();
  });

  it('says so when no one has bought yet', () => {
    render(<CustomersView data={{ ...data([]), repeatRatePercent: 0, averageSpent: 0 }} />);
    expect(screen.getAllByText('No one has bought from the website yet.')[0]).toBeVisible();
  });
});
