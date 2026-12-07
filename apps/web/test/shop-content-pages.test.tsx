// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  afterEach(() => {
    vi.unstubAllEnvs();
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

  it('W9 GiftPacksPage renders custom assortments linking to catalogue & trade enquiry without wholesale prices', () => {
    render(<GiftPacksPage />);
    expect(screen.getByRole('heading', { name: /Festival & gift packs/i })).toBeVisible();
    expect(screen.getByText(/custom assortments/i)).toBeVisible();
    expect(screen.getByText('Traditional Festival Assortment')).toBeVisible();
    expect(screen.getByText('Kithul & Heritage Sweet Gift Box')).toBeVisible();
    expect(screen.getByRole('link', { name: /Browse individual retail packs/i })).toHaveAttribute(
      'href',
      '/catalogue',
    );
    expect(
      screen.getByRole('link', { name: /Request a bulk or custom gift quote/i }),
    ).toHaveAttribute('href', '/trade-enquiry');
    expect(screen.queryByText(/wholesale/i)).toBeNull();
  });

  it('W10 OurStoryPage identifies Jogy Products as a distributor without claiming to make sweets', () => {
    render(<OurStoryPage />);
    expect(screen.getByRole('heading', { name: 'Our story' })).toBeVisible();
    expect(
      screen.getByText(/Jogy Products is a sweets distributor in Thelwatta, Hikkaduwa/i),
    ).toBeVisible();
    expect(
      screen.getByText(/deliver them by lorry to retail shops and supermarkets/i),
    ).toBeVisible();
    expect(
      screen.getAllByText(/courier delivery and cash on delivery/i).length,
    ).toBeGreaterThanOrEqual(1);

    const bodyText = document.body.textContent ?? '';
    expect(bodyText).not.toMatch(/we make|homemade|home-made|made by us/i);
    expect(bodyText).not.toMatch(/founded in \d{4}|since \d{4}/i);
  });

  it('W11 ContactPage reads shop contact channels from env and states customers can order online any time', () => {
    vi.stubEnv('SHOP_PHONE', '0701604400');
    vi.stubEnv('SHOP_WHATSAPP', '0701604400');
    vi.stubEnv('SHOP_EMAIL', 'jogyproducts@gmail.com');
    vi.stubEnv('SHOP_ADDRESS', 'Thelwatta, Hikkaduwa');

    render(<ContactPage />);
    expect(screen.getByRole('heading', { name: 'Contact Jogy Products' })).toBeVisible();
    expect(screen.getAllByText(/Order online any time/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('link', { name: '0701604400' })).toHaveAttribute(
      'href',
      'tel:+94701604400',
    );
    expect(screen.getByRole('link', { name: /WhatsApp 0701604400/i })).toHaveAttribute(
      'href',
      'https://wa.me/94701604400',
    );
    expect(screen.getByRole('link', { name: 'jogyproducts@gmail.com' })).toHaveAttribute(
      'href',
      'mailto:jogyproducts@gmail.com',
    );
    expect(screen.getByText('Thelwatta, Hikkaduwa').closest('address')).not.toBeNull();
    expect(screen.getByRole('link', { name: /Open trade enquiry form/i })).toHaveAttribute(
      'href',
      '/trade-enquiry',
    );
  });

  it('W11 ContactPage omits unconfigured contact channels cleanly while keeping online ordering info', () => {
    vi.stubEnv('SHOP_PHONE', '');
    vi.stubEnv('SHOP_WHATSAPP', '');
    vi.stubEnv('SHOP_EMAIL', '');
    vi.stubEnv('SHOP_ADDRESS', '');

    render(<ContactPage />);
    expect(screen.queryByRole('heading', { name: /Phone/i })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'WhatsApp' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Email' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Online ordering' })).toBeVisible();
  });

  it('W12 TradeEnquiryPage validates fields and links formatted summary to WhatsApp and email', async () => {
    vi.stubEnv('SHOP_WHATSAPP', '0701604400');
    vi.stubEnv('SHOP_EMAIL', 'jogyproducts@gmail.com');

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

    const whatsappLink = screen.getByRole('link', { name: /Send on WhatsApp/i });
    expect(whatsappLink.getAttribute('href')).toMatch(
      /^https:\/\/wa\.me\/94701604400\?text=Jogy%20Products%20Trade%20Enquiry/,
    );
    expect(whatsappLink).toHaveAttribute('rel', 'noopener noreferrer');

    const emailLink = screen.getByRole('link', { name: /Send by email/i });
    expect(emailLink.getAttribute('href')).toMatch(
      /^mailto:jogyproducts@gmail\.com\?subject=Trade%20enquiry%20ENQ-\d{4}/,
    );

    expect(screen.getByRole('button', { name: 'Copy summary' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Start another enquiry' }));
    expect(screen.getByRole('button', { name: 'Prepare trade enquiry' })).toBeVisible();
  });
});
