import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  Banknote,
  MapPin,
  Package,
  PackageSearch,
  ShoppingBag,
  Smartphone,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { z } from 'zod';
import { WEB_DELIVERY_CHARGE, WebProductSchema } from '@jogylink/shared';
import { formatRs } from '../../../lib/format';
import { publicGet } from '../../../lib/public-api';
import { shopContact } from '../../../lib/shop-contact';
import {
  HERO_LABEL,
  HERO_PHOTO_ALT,
  MARQUEE_SWEETS,
  SEASONAL_BANNER,
} from '../../../lib/shop-home-content';
import { heroPhotoUrl, withPhotos } from '../../../lib/shop-images';
import { sellableOnline, type ShopProduct } from '../../../lib/shop-products';
import { CatalogueGrid } from '../catalogue/catalogue-grid';
import { PalmFrond, Sparkle, WavePattern } from './decorations';
import { HeroIllustration } from './hero-illustration';
import { Reveal } from './reveal';
import { SeasonalBanner } from './seasonal-banner';
import { SweetsMarquee } from './sweets-marquee';
import { TrackForm } from './track-form';
import { VisitUs } from './visit-us';

// Same as the catalogue: rendered per request, product list reused for 60 s via publicGet.
export const dynamic = 'force-dynamic';

// Jogy Products is a DISTRIBUTOR: it buys from local makers and suppliers and delivers. It
// does not make the sweets, so no wording here may say or imply that it does.
const HEADLINE = 'Traditional Sri Lankan sweets from trusted local makers, delivered to your door';

const DESCRIPTION =
  'Jogy Products delivers traditional Sri Lankan sweets from trusted local makers: kalu dodol, ' +
  'aluwa, kavum, athirasa, bibikkan and toffee. Order online, delivered by courier, pay by card ' +
  'or cash on delivery.';

export const metadata: Metadata = {
  title: 'Jogy Products · Traditional Sri Lankan sweets, delivered to your door',
  description: DESCRIPTION,
  keywords: [
    'kalu dodol',
    'aluwa',
    'kavum',
    'athirasa',
    'bibikkan',
    'toffee',
    'Sri Lankan sweets',
    'cash on delivery',
  ],
  alternates: { canonical: '/shop' },
  openGraph: {
    type: 'website',
    siteName: 'Jogy Products',
    url: '/shop',
    title: HEADLINE,
    description: DESCRIPTION,
    locale: 'en_LK',
  },
};

/**
 * Shared shape of the two hero buttons. Plain links rather than @jogylink/ui/shadcn Button:
 * importing that entry point currently breaks the web typecheck (two @types/react copies).
 */
const HERO_BUTTON =
  'inline-flex h-14 items-center justify-center gap-2 rounded-control text-h3 font-bold outline-offset-2 transition focus-visible:outline-2 focus-visible:outline-ring';

/** How many products the home page shows. The full list is on W2. */
const FEATURED_COUNT = 4;

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: ShoppingBag,
    title: 'Order',
    text: 'Choose your sweets and check out. No account needed.',
  },
  {
    icon: Package,
    title: 'We pack',
    text: 'We pack your order and text you a link to follow it.',
  },
  {
    icon: Truck,
    title: 'Courier delivers',
    text: `A courier brings it to your door. Delivery is ${formatRs(WEB_DELIVERY_CHARGE)} per order.`,
  },
  {
    icon: Banknote,
    title: 'Pay your way',
    text: 'Pay by card when you order, or in cash to the courier when your sweets arrive.',
  },
];

/**
 * The featured products. A failed product list must not take the whole home page down (the
 * hero, steps and tracking box still work), so errors become "nothing to feature".
 */
async function featuredProducts(): Promise<ShopProduct[]> {
  try {
    const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
      revalidateSeconds: 60,
    }).then(sellableOnline);
    return result.kind === 'ok' ? withPhotos(result.data.slice(0, FEATURED_COUNT)) : [];
  } catch {
    return [];
  }
}

/** Search engines: who we are and how people pay. Only facts the site already states. */
function storeJsonLd(contact: ReturnType<typeof shopContact>) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: 'Jogy Products',
    description: DESCRIPTION,
    address: {
      '@type': 'PostalAddress',
      // The address comes only from SHOP_ADDRESS; nothing about it is hardcoded.
      ...(contact.address ? { streetAddress: contact.address } : {}),
      addressCountry: 'LK',
    },
    currenciesAccepted: 'LKR',
    paymentAccepted: 'Cash, Credit Card',
    ...(contact.phone ? { telephone: `+${contact.phone.international}` } : {}),
  };
  // The address comes from .env: escape "<" so it can never close the <script> tag.
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function HeroVisual({ photo }: { photo: string | null }) {
  return (
    <div className="relative mx-auto w-full max-w-md lg:max-w-none">
      {/* gold block behind, slightly turned, for depth */}
      <div
        aria-hidden="true"
        className="absolute inset-4 translate-x-3 translate-y-3 rotate-3 rounded-modal bg-gold/70"
      />
      {photo ? (
        <div className="relative aspect-[4/5] overflow-hidden rounded-modal shadow-level-3">
          <Image
            src={photo}
            alt={HERO_PHOTO_ALT}
            fill
            priority
            sizes="(min-width: 1024px) 40vw, 90vw"
            className="object-cover"
          />
        </div>
      ) : (
        <div className="relative rounded-modal bg-card/70 p-4 shadow-level-3 backdrop-blur-sm">
          <HeroIllustration className="h-auto w-full" />
        </div>
      )}
    </div>
  );
}

/** W1 — Home (M8). Public, no login. */
export default async function ShopHomePage() {
  const products = await featuredProducts();
  const contact = shopContact();

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: storeJsonLd(contact) }}
      />

      {/* ---------- Hero ---------- */}
      <section
        aria-labelledby="home-title"
        className="relative overflow-hidden bg-linear-to-br from-background via-background to-gold/45"
      >
        <PalmFrond className="pointer-events-none absolute -top-10 -left-16 h-80 w-80 text-accent-foreground/10 sm:h-[28rem] sm:w-[28rem]" />
        <WavePattern
          id="hero-waves"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full text-gold/50"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 pt-10 pb-16 sm:pt-14 lg:grid-cols-12 lg:gap-8 lg:pt-20 lg:pb-24">
          <div className="lg:col-span-7">
            {HERO_LABEL && (
              <p className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-card/80 px-4 py-1.5 text-caption font-bold tracking-wide text-accent-foreground uppercase shadow-level-1">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {HERO_LABEL}
              </p>
            )}
            <h1
              id="home-title"
              className="mt-5 text-[40px] leading-[1.05] font-extrabold tracking-tight text-foreground sm:text-[52px] lg:text-[64px]"
            >
              Traditional Sri Lankan sweets from trusted local makers,{' '}
              <span className="relative whitespace-nowrap text-primary">
                delivered
                <svg
                  viewBox="0 0 200 12"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="absolute -bottom-2 left-0 h-3 w-full text-gold"
                >
                  <path
                    d="M2 9 Q50 1 100 6 T198 4"
                    fill="none"
                    strokeWidth={5}
                    strokeLinecap="round"
                    className="stroke-current"
                  />
                </svg>
              </span>{' '}
              to your door
            </h1>
            <p className="mt-6 max-w-xl text-h3 leading-relaxed font-normal text-foreground">
              Kalu dodol, aluwa, kavum, toffee and more, from local producers and suppliers we
              trust. Order online and pay by card, or in cash when your sweets arrive.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              {/* The ONE primary action on this screen. A link, so it works before JS loads. */}
              <Link
                href="/catalogue"
                className={`group ${HERO_BUTTON} bg-primary px-8 text-primary-foreground shadow-level-2 hover:bg-accent-foreground`}
              >
                Shop now
                <ArrowRight
                  className="h-5 w-5 transition-transform group-hover:translate-x-1 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </Link>
              <a
                href="#track"
                className={`${HERO_BUTTON} border-2 border-foreground bg-card/80 px-7 text-foreground hover:bg-card`}
              >
                <PackageSearch className="h-5 w-5" aria-hidden="true" />
                Track my order
              </a>
            </div>

            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-body font-semibold text-foreground">
              <li className="flex items-center gap-2">
                <Banknote className="h-5 w-5 text-accent-foreground" aria-hidden="true" />
                Card or Cash on Delivery
              </li>
              <li className="flex items-center gap-2">
                <Truck className="h-5 w-5 text-accent-foreground" aria-hidden="true" />
                Courier delivery {formatRs(WEB_DELIVERY_CHARGE)}
              </li>
              <li className="flex items-center gap-2">
                <Smartphone className="h-5 w-5 text-accent-foreground" aria-hidden="true" />
                No account needed
              </li>
            </ul>
          </div>

          <div className="lg:col-span-5">
            <HeroVisual photo={heroPhotoUrl()} />
          </div>
        </div>
      </section>

      <SweetsMarquee sweets={MARQUEE_SWEETS} />

      {/* ---------- How ordering works: a connected timeline ---------- */}
      <section
        id="how-it-works"
        aria-labelledby="how-title"
        className="mx-auto max-w-6xl scroll-mt-4 px-4 pt-16 sm:pt-20"
      >
        <Reveal>
          <p className="text-caption font-bold tracking-widest text-accent-foreground uppercase">
            Simple as 1, 2, 3, 4
          </p>
          <h2
            id="how-title"
            className="mt-1 text-h1 font-extrabold text-foreground sm:text-display"
          >
            How ordering works
          </h2>
          <div className="relative mt-10">
            {/* desktop: one line joining the four numbers */}
            <div
              aria-hidden="true"
              className="absolute top-7 right-[12.5%] left-[12.5%] hidden h-1 rounded-full bg-linear-to-r from-primary via-gold to-accent-foreground lg:block"
            />
            <ol className="relative grid gap-10 lg:grid-cols-4 lg:gap-6">
              {STEPS.map(({ icon: Icon, title, text }, i) => (
                <li
                  key={title}
                  className="relative flex gap-5 lg:flex-col lg:items-center lg:text-center"
                >
                  {/* mobile: a line down to the next number */}
                  {i < STEPS.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-14 -bottom-10 left-7 w-1 -translate-x-1/2 rounded-full bg-gold lg:hidden"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className="relative z-10 flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-h2 font-extrabold text-primary-foreground shadow-level-2 ring-8 ring-background tabular-nums"
                  >
                    {i + 1}
                  </span>
                  <div className="pt-1 lg:pt-0">
                    <h3 className="flex items-center gap-2 text-h2 font-bold text-foreground lg:justify-center">
                      <Icon className="h-5 w-5 text-accent-foreground" aria-hidden="true" />
                      {title}
                    </h3>
                    <p className="mt-2 max-w-xs text-body leading-relaxed text-foreground">
                      {text}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Reveal>
      </section>

      {/* ---------- Featured products ---------- */}
      <section
        aria-labelledby="featured-title"
        className="mt-16 bg-linear-to-b from-background via-gold/15 to-background py-16 sm:mt-20"
      >
        <Reveal className="mx-auto max-w-6xl px-4">
          <SeasonalBanner text={SEASONAL_BANNER} />
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-caption font-bold tracking-widest text-accent-foreground uppercase">
                <Sparkle className="h-3 w-3 text-gold" />
                Traditional favourites
              </p>
              <h2
                id="featured-title"
                className="mt-1 text-h1 font-extrabold text-foreground sm:text-display"
              >
                Featured sweets
              </h2>
            </div>
            <Link
              href="/catalogue"
              className="group inline-flex items-center gap-1 text-h3 font-bold text-accent-foreground underline-offset-4 hover:underline"
            >
              See all products
              <ArrowRight
                className="h-4 w-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </Link>
          </div>
          {products.length === 0 ? (
            <p className="mt-8 rounded-modal border border-border bg-card p-8 text-body text-card-foreground shadow-level-1">
              We could not show our products just now.{' '}
              <Link href="/catalogue" className="font-semibold text-accent-foreground underline">
                Open the full product list
              </Link>
              .
            </p>
          ) : (
            <CatalogueGrid products={products} />
          )}
        </Reveal>
      </section>

      {/* ---------- Track your order ---------- */}
      <section
        id="track"
        aria-labelledby="track-title"
        className="mx-auto max-w-6xl scroll-mt-4 px-4 pt-4"
      >
        <Reveal>
          <div className="relative overflow-hidden rounded-modal border border-border bg-card p-6 text-card-foreground shadow-level-2 sm:p-10">
            <div
              aria-hidden="true"
              className="absolute -top-16 -right-16 h-48 w-48 rounded-full bg-gold/30"
            />
            <div className="relative grid gap-6 md:grid-cols-[2fr_3fr] md:items-start">
              <div>
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-accent-foreground">
                  <PackageSearch className="h-6 w-6" aria-hidden="true" />
                </span>
                <h2 id="track-title" className="mt-4 text-h1 font-extrabold text-foreground">
                  Track your order
                </h2>
                <p className="mt-2 text-body leading-relaxed text-foreground">
                  Already ordered? Paste the link from your order SMS to see where your sweets are.
                  Lost the SMS? Call or WhatsApp us with your name and phone number.
                </p>
              </div>
              <TrackForm />
            </div>
          </div>
        </Reveal>
      </section>

      {/* ---------- Visit or call us ---------- */}
      <Reveal>
        <VisitUs contact={contact} />
      </Reveal>
    </main>
  );
}
