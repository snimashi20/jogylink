// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PoliciesPage, { metadata } from '../app/(shop)/policies/page';
import { ShopFooter } from '../app/(shop)/shop-footer';
import { POLICY } from '../lib/policies';

beforeEach(() => {
  vi.stubEnv('SHOP_PHONE', '0701604400');
  vi.stubEnv('SHOP_WHATSAPP', '0701604400');
});
afterEach(() => vi.unstubAllEnvs());

describe('Policies page (M8)', () => {
  it('has every section, reachable from the "On this page" links', () => {
    render(<PoliciesPage />);
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    for (const name of [
      'Delivery',
      'Cancelling an order',
      'Damaged, wrong or missing items',
      'Refunds',
      'Freshness and food safety',
      'Your details and privacy',
    ]) {
      const link = within(nav).getByRole('link', { name });
      const id = link.getAttribute('href')!.slice(1);
      expect(screen.getByRole('region', { name })).toHaveAttribute('id', id);
    }
  });

  it('uses the policy numbers and the delivery charge, and food rules for returns', () => {
    render(<PoliciesPage />);
    const returns = screen.getByRole('region', { name: 'Damaged, wrong or missing items' });
    expect(returns).toHaveTextContent(`within ${POLICY.reportWithinHours} hours`);
    expect(returns).toHaveTextContent(/cannot take back an opened pack/);
    expect(screen.getByRole('region', { name: 'Refunds' })).toHaveTextContent(
      `${POLICY.refundWithinWorkingDays} working days`,
    );
    expect(screen.getByRole('region', { name: 'Delivery' })).toHaveTextContent('Rs 350.00');
  });

  it('gives a way to reach the owner by phone and WhatsApp', () => {
    render(<PoliciesPage />);
    const returns = screen.getByRole('region', { name: 'Damaged, wrong or missing items' });
    expect(within(returns).getAllByRole('link', { name: /070 ?160 ?4400/ }).length).toBe(2);
  });

  it('promises no delivery time and says promotions need agreement', () => {
    render(<PoliciesPage />);
    const delivery = screen.getByRole('region', { name: 'Delivery' });
    expect(delivery).not.toHaveTextContent(/\d+\s*(working )?days?/);
    expect(screen.getByRole('region', { name: 'Your details and privacy' })).toHaveTextContent(
      /do not send promotional messages unless you have agreed/,
    );
  });

  it('is indexed, with a canonical link, and linked from the footer', () => {
    expect(metadata.robots).toBeUndefined();
    expect(metadata.alternates?.canonical).toBe('/policies');
    render(<ShopFooter />);
    expect(
      within(screen.getByRole('navigation', { name: 'Footer' })).getByRole('link', {
        name: 'Delivery, returns & privacy',
      }),
    ).toHaveAttribute('href', '/policies');
  });
});
