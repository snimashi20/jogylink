// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ContactPage from '../app/(shop)/contact/page';
import GiftPacksPage from '../app/(shop)/gift-packs/page';
import OurStoryPage from '../app/(shop)/our-story/page';
import { ShopFooter } from '../app/(shop)/shop-footer';
import { ShopHeader } from '../app/(shop)/shop-header';
import TradeEnquiryPage from '../app/(shop)/trade-enquiry/page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/gift-packs',
}));

describe('Public shop navigation & content pages (W9–W12)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('ShopHeader and ShopFooter expose links to all M2 content pages', () => {
    render(
      <>
        <ShopHeader />
        <ShopFooter />
      </>,
    );

    const nav = screen.getByRole('navigation', { name: 'Shop' });
    expect(nav).toHaveTextContent('Products');
    expect(nav).toHaveTextContent('Gift packs');
    expect(nav).toHaveTextContent('Our story');
    expect(nav).toHaveTextContent('Contact');
    expect(nav).toHaveTextContent('Trade enquiry');

    const footer = screen.getByRole('navigation', { name: 'Footer' });
    expect(footer).toHaveTextContent('Festival & gift packs');
    expect(footer).toHaveTextContent('Trade enquiry');
  });

  it('W9 GiftPacksPage renders seasonal gift options without exposing wholesale prices', () => {
    render(<GiftPacksPage />);
    expect(screen.getByRole('heading', { name: /Festival & gift packs/i })).toBeVisible();
    expect(screen.getByText('Traditional Festival Assortment')).toBeVisible();
    expect(screen.getByText('Kithul & Heritage Sweet Gift Box')).toBeVisible();
    expect(screen.getByRole('link', { name: /Browse individual retail packs/i })).toHaveAttribute(
      'href',
      '/catalogue',
    );
    expect(screen.queryByText(/wholesale/i)).toBeNull();
  });

  it('W10 OurStoryPage renders Jogy Products producer & freshness story', () => {
    render(<OurStoryPage />);
    expect(screen.getByRole('heading', { name: 'Our story' })).toBeVisible();
    expect(screen.getByText('Supporting small local producers')).toBeVisible();
    expect(screen.getByText(/Batch-level freshness/i)).toBeVisible();
  });

  it('W11 ContactPage notes unconfirmed contact details honestly and links to Trade enquiry', () => {
    render(<ContactPage />);
    expect(screen.getByRole('heading', { name: 'Contact Jogy Products' })).toBeVisible();
    expect(screen.getByText('Contact Details Pending Confirmation')).toBeVisible();
    expect(screen.getByRole('link', { name: /Open trade enquiry form/i })).toHaveAttribute(
      'href',
      '/trade-enquiry',
    );
  });

  it('W12 TradeEnquiryPage validates fields client-side and shows formatted summary on submit', async () => {
    const user = userEvent.setup();
    render(<TradeEnquiryPage />);

    await user.click(screen.getByRole('button', { name: 'Prepare trade enquiry' }));
    expect(screen.getByText(/Enter your shop, company, or organisation name/i)).toBeVisible();
    expect(screen.getByText(/Sri Lankan mobile number/i)).toBeVisible();

    await user.type(screen.getByLabelText(/Business or shop name/i), 'Lanka Sweets Corner');
    await user.type(screen.getByLabelText(/Contact person/i), 'Saman Silva');
    await user.selectOptions(screen.getByLabelText(/Enquiry type/i), 'corporate_gift');
    await user.type(screen.getByLabelText(/Mobile phone/i), '0771234567');
    await user.type(screen.getByLabelText(/Town or district/i), 'Colombo');
    await user.type(screen.getByLabelText(/Estimated packs/i), '50');
    await user.type(
      screen.getByLabelText(/Sweets & delivery details/i),
      'Need 50 New Year sweet boxes.',
    );

    await user.click(screen.getByRole('button', { name: 'Prepare trade enquiry' }));

    expect(screen.getByRole('status')).toHaveTextContent(/Trade enquiry prepared \(ENQ-\d{4}\)/);
    expect(screen.getByText('Lanka Sweets Corner')).toBeVisible();
    expect(screen.getByText('Corporate / festival gift bulk')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Start another enquiry' }));
    expect(screen.getByRole('button', { name: 'Prepare trade enquiry' })).toBeVisible();
  });
});
