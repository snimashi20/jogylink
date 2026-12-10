import type { Metadata } from 'next';
import Link from 'next/link';
import { Clock, Mail, MapPin, MessageCircle, Phone, Truck } from 'lucide-react';
import {
  mailtoHref,
  mapsHref,
  shopContact,
  telHref,
  whatsappHref,
} from '../../../lib/shop-contact';
import { Breadcrumb, StatusChip } from '../shop-ui';
import { pageMetadata } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({
  title: 'Contact · Jogy Products',
  description:
    'Customer support, online order tracking guidance, and trade enquiry channels for Jogy Products.',
  path: '/contact',
});

/**
 * W11 — Contact page.
 * Reads phone, WhatsApp, email and address from `shopContact()` (.env); leaves unconfigured
 * channels out and states that customers can order online any time instead of fixed hours.
 */
export default function ContactPage() {
  const { phone, whatsapp, email, address } = shopContact();

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: 'Contact' }]} />

      <section className="mt-4 rounded-card border border-sand bg-white p-6 shadow-level-1 sm:p-8">
        <StatusChip tone="safe" label="Order online any time" size="md" />
        <h1 className="mt-3 text-h1 font-bold text-charcoal">Contact Jogy Products</h1>
        <p className="mt-2 max-w-2xl text-body text-charcoal">
          Reach us using the same customer and trade contact channels below for online retail
          orders, shop restocking, supermarket supply, or bulk festival gift packs.
        </p>
      </section>

      <section aria-labelledby="channels-heading" className="mt-8">
        <h2 id="channels-heading" className="text-h2 font-semibold text-charcoal">
          Direct contact channels
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {phone ? (
            <article className="rounded-card border border-sand bg-white p-6">
              <div className="flex items-center gap-2 text-brand-deep">
                <Phone aria-hidden="true" className="h-5 w-5" />
                <h3 className="text-h3 font-semibold text-charcoal">
                  Phone (Customer &amp; Trade)
                </h3>
              </div>
              <p className="mt-2 text-body text-stone">
                Call us directly for online retail help, shop deliveries, or trade enquiries.
              </p>
              <p className="mt-3">
                <a
                  href={telHref(phone)}
                  className="text-body font-semibold text-brand-deep tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {phone.display}
                </a>
              </p>
            </article>
          ) : null}

          {whatsapp ? (
            <article className="rounded-card border border-sand bg-white p-6">
              <div className="flex items-center gap-2 text-brand-deep">
                <MessageCircle aria-hidden="true" className="h-5 w-5" />
                <h3 className="text-h3 font-semibold text-charcoal">WhatsApp</h3>
              </div>
              <p className="mt-2 text-body text-stone">
                Send a message on WhatsApp for quick product questions, order checks, or trade
                enquiries.
              </p>
              <p className="mt-3">
                <a
                  href={whatsappHref(whatsapp)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-body font-semibold text-brand-deep tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  WhatsApp {whatsapp.display}
                  <span className="sr-only"> (opens WhatsApp)</span>
                </a>
              </p>
            </article>
          ) : null}

          {email ? (
            <article className="rounded-card border border-sand bg-white p-6">
              <div className="flex items-center gap-2 text-brand-deep">
                <Mail aria-hidden="true" className="h-5 w-5" />
                <h3 className="text-h3 font-semibold text-charcoal">Email</h3>
              </div>
              <p className="mt-2 text-body text-stone">
                Write to us for retail order questions, supplier queries, or bulk festival quotes.
              </p>
              <p className="mt-3">
                <a
                  href={mailtoHref(email)}
                  className="text-body font-semibold text-brand-deep break-all hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {email}
                </a>
              </p>
            </article>
          ) : null}

          {address ? (
            <article className="rounded-card border border-sand bg-white p-6">
              <div className="flex items-center gap-2 text-brand-deep">
                <MapPin aria-hidden="true" className="h-5 w-5" />
                <h3 className="text-h3 font-semibold text-charcoal">Distribution address</h3>
              </div>
              <address className="mt-2 text-body text-charcoal not-italic">{address}</address>
              <p className="mt-3">
                <a
                  href={mapsHref(address)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-body font-semibold text-brand-deep hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  Get directions
                  <span className="sr-only"> (opens Google Maps)</span>
                </a>
              </p>
            </article>
          ) : null}

          <article className="rounded-card border border-sand bg-white p-6">
            <div className="flex items-center gap-2 text-brand-deep">
              <Clock aria-hidden="true" className="h-5 w-5" />
              <h3 className="text-h3 font-semibold text-charcoal">Online ordering</h3>
            </div>
            <p className="mt-2 text-body text-charcoal">
              Order online any time — our online catalogue accepts orders 24/7 with courier delivery
              across Sri Lanka and cash on delivery.
            </p>
          </article>
        </div>
      </section>

      <section className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-6">
          <div className="flex items-center gap-2 text-brand-deep">
            <Truck aria-hidden="true" className="h-5 w-5" />
            <h2 className="text-h3 font-semibold text-charcoal">Checking an online order?</h2>
          </div>
          <p className="mt-2 text-body text-stone">
            When your order is placed, you receive a private tracking link by SMS. Open that link to
            view live parcel status, courier name, and tracking number.
          </p>
          <div className="mt-4">
            <Link
              href="/catalogue"
              className="text-body font-semibold text-brand-deep hover:underline"
            >
              Return to online catalogue →
            </Link>
          </div>
        </div>

        <div className="rounded-card border border-sand bg-white p-6">
          <h2 className="text-h3 font-semibold text-charcoal">Shop or bulk gift enquiry</h2>
          <p className="mt-2 text-body text-stone">
            Want to stock Jogy Products in your retail shop, supermarket, or arrange a corporate
            festival pack order? Prepare a structured enquiry in under a minute.
          </p>
          <div className="mt-5">
            <Link
              href="/trade-enquiry"
              className="inline-flex h-12 items-center justify-center rounded-control bg-brand px-5 text-body font-semibold text-white transition-colors hover:bg-brand-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Open trade enquiry form
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
