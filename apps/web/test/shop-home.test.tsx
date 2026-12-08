// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WEB_DELIVERY_CHARGE } from '@jogylink/shared';
import ShopHomePage, { metadata } from '../app/(shop)/shop/page';
import { ShopFooter } from '../app/(shop)/shop-footer';
import { formatRs } from '../lib/format';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const TOKEN = 'a'.repeat(43);

const product = (n: number, over: Record<string, unknown> = {}) => ({
  id: `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`,
  sku: `KD-${n}`,
  name: `Kalu Dodol ${n}`,
  unitType: 'piece',
  retailPrice: 165,
  ...over,
});

function mockApi(status: number, body?: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body ?? {}), { status })),
  );
}

async function renderHome() {
  render(await ShopHomePage());
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('W1 home page', () => {
  it('has one h1, "Shop now" to the catalogue and "Track my order" to the tracking box', async () => {
    mockApi(200, [product(1)]);
    await renderHome();

    const h1 = screen.getAllByRole('heading', { level: 1 });
    expect(h1).toHaveLength(1);
    expect(h1[0]).toHaveTextContent(
      'Traditional Sri Lankan sweets from trusted local makers, delivered to your door',
    );
    // "delivered" stays highlighted
    expect(within(h1[0]!).getByText('delivered')).toHaveClass('text-primary');
    expect(screen.getByRole('link', { name: /Shop now/ })).toHaveAttribute('href', '/catalogue');
    expect(screen.getByRole('link', { name: /Track my order/ })).toHaveAttribute('href', '#track');
    expect(document.getElementById('track')).toContainElement(
      screen.getByRole('heading', { name: 'Track your order' }),
    );
  });

  it('draws the sweets while there is no hero photo', async () => {
    mockApi(200, []);
    await renderHome();
    expect(screen.getByRole('img', { name: /Illustration: a brass tray/ })).toBeInTheDocument();
  });

  it('never says or implies that Jogy Products makes the sweets (it is a distributor)', async () => {
    vi.stubEnv('SHOP_ADDRESS', '');
    mockApi(200, [product(1)]);
    const { container } = render(await ShopHomePage());
    render(<ShopFooter />, { container: container.appendChild(document.createElement('div')) });
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/homemade|home-made|our kitchen|our recipe|we make|made by us/i);
    expect(text).not.toMatch(/sweet traditions/i);
    // Hikkaduwa is only our location (address, Visit us), not part of the pitch.
    expect(text).not.toMatch(/Hikkaduwa/);
    expect(metadata.title).not.toMatch(/Hikkaduwa/);
    expect(metadata.description).toMatch(/trusted local makers/);
  });

  it('shows "How ordering works" as four numbered steps, in order', async () => {
    mockApi(200, []);
    await renderHome();
    const how = screen.getByRole('heading', { name: 'How ordering works' }).closest('section')!;
    const list = within(how).getByRole('list');
    expect(list.tagName).toBe('OL'); // the numbers are real list numbers for screen readers
    const steps = within(list).getAllByRole('listitem');
    expect(steps.map((s) => within(s).getByRole('heading').textContent)).toEqual([
      'Order',
      'We pack',
      'Courier delivers',
      'Pay on delivery',
    ]);
    expect(how).toHaveTextContent(formatRs(WEB_DELIVERY_CHARGE));
  });

  it('lists the sweets in the marquee once for screen readers, with a pause button', async () => {
    mockApi(200, []);
    await renderHome();
    const strip = screen.getByRole('region', { name: 'Sweets we deliver' });
    expect(
      within(strip)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Kalu dodol', 'Aluwa', 'Kavum', 'Athirasa', 'Bibikkan', 'Toffee']);
    const pause = within(strip).getByRole('button', { name: /Pause the moving list/ });
    expect(pause).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(pause);
    expect(pause).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows no customer reviews or testimonials', async () => {
    mockApi(200, [product(1)]);
    await renderHome();
    expect(document.body).not.toHaveTextContent(/review|testimonial|best seller|★/i);
  });

  it('features at most four products, never one sold by weight, from the public API', async () => {
    mockApi(200, [
      product(1, { unitType: 'weight', name: 'Loose Aluwa' }),
      product(2),
      product(3),
      product(4),
      product(5),
      product(6),
    ]);
    await renderHome();

    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/shop\/products$/),
      expect.anything(),
    );
    const featured = screen.getByRole('heading', { name: 'Featured sweets' }).closest('section')!;
    expect(within(featured).getAllByRole('article')).toHaveLength(4);
    expect(within(featured).queryByText('Loose Aluwa')).toBeNull();
    expect(within(featured).getByText('Kalu Dodol 2')).toBeInTheDocument();
    // No photo in public/product-photos yet, so each card draws its sweet instead.
    expect(
      within(featured).getByRole('img', { name: 'Illustration of Kalu Dodol 2' }),
    ).toHaveAttribute('data-sweet', 'dodol');
    expect(within(featured).queryByText(/photo coming soon/i)).toBeNull();
  });

  it('adds a featured product to the cart', async () => {
    mockApi(200, [product(1)]);
    await renderHome();
    await userEvent.click(screen.getByRole('button', { name: 'Add Kalu Dodol 1 to cart' }));
    expect(screen.getByRole('status')).toHaveTextContent('Added Kalu Dodol 1 to your cart.');
  });

  it('still shows the rest of the page when the product list fails', async () => {
    mockApi(500);
    await renderHome();
    expect(screen.getByText(/could not show our products just now/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Track your order' })).toBeInTheDocument();
  });

  it('describes the shop for search engines', () => {
    expect(metadata.title).toMatch(/Jogy Products/);
    expect(metadata.description).toMatch(/cash on delivery/i);
    expect(metadata.robots).toBeUndefined(); // unlike a tracking page, home must be indexed
  });
});

describe('W1 track your order box', () => {
  beforeEach(async () => {
    mockApi(200, []);
    await renderHome();
  });

  it('opens the tracking page from a pasted SMS link', async () => {
    await userEvent.type(
      screen.getByLabelText('Tracking link from your SMS'),
      `https://jogy.lk/track/${TOKEN}?placed=1`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Track order' }));
    expect(push).toHaveBeenCalledWith(`/track/${TOKEN}`);
  });

  it('says how to fix an input that is not a tracking link', async () => {
    await userEvent.type(screen.getByLabelText('Tracking link from your SMS'), 'WO-2026-00042');
    await userEvent.click(screen.getByRole('button', { name: 'Track order' }));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/whole tracking link/);
  });
});

describe('Shop footer', () => {
  it('shows the delivery charge and links to Our Story and Contact', () => {
    render(<ShopFooter />);
    expect(screen.getByRole('contentinfo')).toHaveTextContent(formatRs(WEB_DELIVERY_CHARGE));
    expect(screen.getByRole('link', { name: 'Our Story' })).toHaveAttribute('href', '/our-story');
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/contact');
  });

  it('links the phone and WhatsApp numbers from the environment', () => {
    vi.stubEnv('SHOP_PHONE', '077 123 4567');
    vi.stubEnv('SHOP_WHATSAPP', '+94 71 765 4321');
    render(<ShopFooter />);
    expect(screen.getByRole('link', { name: '077 123 4567' })).toHaveAttribute(
      'href',
      'tel:+94771234567',
    );
    const wa = screen.getByRole('link', { name: /071|71 765 4321/ });
    expect(wa).toHaveAttribute('href', 'https://wa.me/94717654321');
    expect(wa).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('leaves the numbers and address out rather than show made-up ones', () => {
    vi.stubEnv('SHOP_PHONE', '');
    vi.stubEnv('SHOP_WHATSAPP', '');
    vi.stubEnv('SHOP_ADDRESS', '');
    render(<ShopFooter />);
    expect(screen.queryByRole('heading', { name: 'Talk to us' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Visit us' })).toBeNull();
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });

  it('shows the address from the environment with a directions link', () => {
    vi.stubEnv('SHOP_ADDRESS', '12 Sample Road, Testtown');
    render(<ShopFooter />);
    expect(screen.getByText('12 Sample Road, Testtown').closest('address')).not.toBeNull();
    expect(screen.getByRole('link', { name: /Get directions/ })).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=12%20Sample%20Road%2C%20Testtown',
    );
  });
});

describe('W1 visit or call us', () => {
  it('is hidden when no address, phone or WhatsApp is set', async () => {
    vi.stubEnv('SHOP_PHONE', '');
    vi.stubEnv('SHOP_WHATSAPP', '');
    vi.stubEnv('SHOP_ADDRESS', '');
    mockApi(200, []);
    await renderHome();
    expect(screen.queryByRole('heading', { name: 'Visit or call us' })).toBeNull();
  });

  it('offers the address, a click-to-call link and a WhatsApp chat from the environment', async () => {
    vi.stubEnv('SHOP_PHONE', '077 123 4567');
    vi.stubEnv('SHOP_WHATSAPP', '077 765 4321');
    vi.stubEnv('SHOP_ADDRESS', '12 Sample Road, Testtown');
    mockApi(200, []);
    await renderHome();
    const visit = screen.getByRole('heading', { name: 'Visit or call us' }).closest('section')!;
    expect(within(visit).getByText('12 Sample Road, Testtown')).toBeInTheDocument();
    expect(within(visit).getByRole('link', { name: /Call 077 123 4567/ })).toHaveAttribute(
      'href',
      'tel:+94771234567',
    );
    const wa = within(visit).getByRole('link', { name: /Chat on WhatsApp/ });
    expect(wa.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/94777654321\?text=Hello/);
    expect(within(visit).getByText(/call or WhatsApp before you visit/)).toBeInTheDocument();
  });
});

describe('W1 seasonal banner', () => {
  it('is hidden when its text is empty', async () => {
    const { SeasonalBanner } = await import('../app/(shop)/shop/seasonal-banner');
    const { container } = render(<SeasonalBanner text="  " />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the text when set', async () => {
    const { SeasonalBanner } = await import('../app/(shop)/shop/seasonal-banner');
    render(<SeasonalBanner text="Avurudu sweets — order early" />);
    expect(screen.getByRole('complementary', { name: 'Seasonal notice' })).toHaveTextContent(
      'Avurudu sweets — order early',
    );
  });
});

describe('W1 fade-in on scroll', () => {
  it('never hides content when the browser cannot observe scrolling', async () => {
    const { Reveal } = await import('../app/(shop)/shop/reveal');
    render(<Reveal>Hello</Reveal>);
    expect(screen.getByText('Hello')).toHaveClass('opacity-100');
  });

  it('never hides content for visitors who ask for reduced motion', async () => {
    const observe = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      vi.fn(() => ({ observe, disconnect: vi.fn() })),
    );
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 5000,
    } as DOMRect);
    const { Reveal } = await import('../app/(shop)/shop/reveal');
    render(<Reveal>Hello</Reveal>);
    expect(screen.getByText('Hello')).toHaveClass('opacity-100');
    expect(observe).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('fades in content below the fold once it scrolls into view', async () => {
    let onChange: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      vi.fn(function (cb: typeof onChange) {
        onChange = cb;
        return { observe: vi.fn(), disconnect: vi.fn() };
      }),
    );
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 5000,
    } as DOMRect);
    const { Reveal } = await import('../app/(shop)/shop/reveal');
    render(<Reveal>Hello</Reveal>);
    expect(screen.getByText('Hello')).toHaveClass('opacity-0');
    act(() => onChange([{ isIntersecting: true }]));
    expect(screen.getByText('Hello')).toHaveClass('opacity-100');
    vi.restoreAllMocks();
  });
});
