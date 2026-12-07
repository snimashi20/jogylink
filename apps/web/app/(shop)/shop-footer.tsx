import Link from 'next/link';

const FOOTER_LINKS = [
  { href: '/catalogue', label: 'Products' },
  { href: '/gift-packs', label: 'Festival & gift packs' },
  { href: '/our-story', label: 'Our story' },
  { href: '/contact', label: 'Contact' },
  { href: '/trade-enquiry', label: 'Trade enquiry' },
  { href: '/cart', label: 'Cart' },
] as const;

export function ShopFooter() {
  return (
    <footer className="mt-12 border-t border-sand bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-body font-bold tracking-tight text-brand-deep uppercase">
            Jogy Products
          </p>
          <p className="mt-1 text-caption text-stone">
            Traditional Sri Lankan sweets with batch freshness tracking and courier delivery.
          </p>
        </div>

        <nav
          aria-label="Footer"
          className="flex flex-wrap gap-x-5 gap-y-2 text-caption font-semibold"
        >
          {FOOTER_LINKS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className="text-charcoal hover:text-brand-deep hover:underline"
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
