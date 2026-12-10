import type { Metadata } from 'next';
import Link from 'next/link';
import { Gift, PackageCheck, Sparkles, Truck } from 'lucide-react';
import { WEB_DELIVERY_CHARGE } from '@jogylink/shared';
import { Breadcrumb, StatusChip } from '../shop-ui';
import { formatRs } from '../../../lib/format';
import { pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Festival & Gift Packs · Jogy Products',
  description:
    'Seasonal Sri Lankan sweet assortments, family gift boxes, and custom bulk festival packs from Jogy Products.',
  path: '/gift-packs',
});

const GIFT_COLLECTIONS = [
  {
    id: 'festival-assortment',
    title: 'Traditional Festival Assortment',
    badge: { label: 'Seasonal celebration', tone: 'watch' as const },
    description:
      'Classic Sri Lankan festive sweets curated for Sinhala & Tamil New Year, Vesak, and family gatherings.',
    items: [
      'Kalu Dodol & Bibikkan',
      'Kavum, Konda Kavum & Mung Kavum',
      'Kokis, Aasmi & Athirasa',
      'Aluwa, Rulan Aluwa & Weli Thalapa',
    ],
  },
  {
    id: 'kithul-treacle-box',
    title: 'Kithul & Heritage Sweet Gift Box',
    badge: { label: 'Popular gift option', tone: 'safe' as const },
    description:
      'Rich jaggery, treacle, and sweetmeat favourites packed fresh for home gifting and diaspora family orders.',
    items: [
      'Kithul Treacle (375ml) & Jaggery (Hakuru)',
      'Cashew Fudge & Pol Toffee',
      'Thala Guli & Peanut Brittle',
      'Wood Apple Jam (300g) & Dodol Bites',
    ],
  },
  {
    id: 'corporate-bulk-packs',
    title: 'Corporate & Event Bulk Packs',
    badge: { label: 'Made to enquiry', tone: 'info' as const },
    description:
      'Assorted sweet boxes arranged for office celebrations, festive staff gifts, and community events.',
    items: [
      'Custom mix of Jogy Products sweet lines',
      'Batch-dated packs prepared fresh to schedule',
      'Coordinated Sri Lanka delivery or bulk drop-off',
      'Dedicated trade quote via our enquiry form',
    ],
  },
] as const;

/** W9 — Festival & Gift Packs. Public website page; never displays wholesale or supplier pricing. */
export default function GiftPacksPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Breadcrumb
        items={[{ label: 'Products', href: '/catalogue' }, { label: 'Festival & gift packs' }]}
      />

      <section className="mt-4 rounded-card border border-sand bg-white p-6 shadow-level-1 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip
            tone="watch"
            label="Festival & Gift Range"
            icon={<Gift className="h-3.5 w-3.5" />}
            size="md"
          />
        </div>
        <h1 className="mt-3 text-h1 font-bold text-charcoal">Festival &amp; gift packs</h1>
        <p className="mt-2 max-w-2xl text-body text-charcoal">
          Share traditional Sri Lankan sweets sourced from local suppliers and producers with
          family, colleagues, and guests. Rather than fixed pre-packed gift boxes, we offer custom
          assortments — mix individual packs from our online catalogue or request a tailored bulk
          festival order.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/catalogue"
            className="inline-flex h-12 items-center justify-center rounded-control bg-brand px-5 text-body font-semibold text-white transition-colors hover:bg-brand-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Browse individual retail packs
          </Link>
          <Link
            href="/trade-enquiry"
            className="inline-flex h-12 items-center justify-center rounded-control border border-charcoal bg-white px-5 text-body font-semibold text-charcoal transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Request a bulk or custom gift quote
          </Link>
        </div>
      </section>

      <section aria-labelledby="collections-heading" className="mt-8">
        <h2 id="collections-heading" className="text-h2 font-semibold text-charcoal">
          Gift &amp; seasonal options
        </h2>
        <p className="mt-1 text-body text-stone">
          Individual packs are priced live in our online catalogue. Custom gift hampers are quoted
          on request based on your selected sweets and pack count.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {GIFT_COLLECTIONS.map((pack) => (
            <article
              key={pack.id}
              className="flex flex-col justify-between rounded-card border border-sand bg-white p-6 shadow-level-1"
            >
              <div>
                <StatusChip tone={pack.badge.tone} label={pack.badge.label} />
                <h3 className="mt-3 text-h3 font-semibold text-charcoal">{pack.title}</h3>
                <p className="mt-2 text-body text-stone">{pack.description}</p>
                <ul className="mt-4 space-y-1.5 border-t border-sand pt-4 text-body text-charcoal">
                  {pack.items.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Sparkles aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-brand" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 border-t border-sand pt-4">
                <Link
                  href={pack.id === 'corporate-bulk-packs' ? '/trade-enquiry' : '/catalogue'}
                  className="text-body font-semibold text-brand-deep hover:underline"
                >
                  {pack.id === 'corporate-bulk-packs'
                    ? 'Send bulk gift enquiry →'
                    : 'View available sweets →'}
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-6">
          <div className="flex items-center gap-2 text-brand-deep">
            <PackageCheck aria-hidden="true" className="h-5 w-5" />
            <h2 className="text-h3 font-semibold text-charcoal">Freshness checked by batch</h2>
          </div>
          <p className="mt-2 text-body text-stone">
            Sweets from small local producers are logged with production and expiry dates at
            arrival, so gift orders are packed from verified, active batches.
          </p>
        </div>

        <div className="rounded-card border border-sand bg-white p-6">
          <div className="flex items-center gap-2 text-brand-deep">
            <Truck aria-hidden="true" className="h-5 w-5" />
            <h2 className="text-h3 font-semibold text-charcoal">Courier delivery &amp; tracking</h2>
          </div>
          <p className="mt-2 text-body text-stone">
            Standard online orders ship by courier with a flat {formatRs(WEB_DELIVERY_CHARGE)}{' '}
            delivery charge and SMS tracking updates. Bulk festival deliveries are scheduled
            directly with our team.
          </p>
        </div>
      </section>
    </main>
  );
}
