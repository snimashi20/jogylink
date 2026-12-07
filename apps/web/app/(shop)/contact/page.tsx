import type { Metadata } from 'next';
import Link from 'next/link';
import { Clock, Mail, MapPin, Phone, Truck } from 'lucide-react';
import { Breadcrumb, StatusChip } from '../shop-ui';

export const metadata: Metadata = {
  title: 'Contact · Jogy Products',
  description:
    'Customer support, online order tracking guidance, and trade enquiry channels for Jogy Products.',
};

const CONTACT_CHANNELS = [
  {
    id: 'phone',
    icon: Phone,
    title: 'Phone & WhatsApp',
    detail: 'Official phone / WhatsApp number to be added by Jogy Products before launch.',
  },
  {
    id: 'email',
    icon: Mail,
    title: 'Email',
    detail: 'Official customer & trade email address to be added by Jogy Products before launch.',
  },
  {
    id: 'address',
    icon: MapPin,
    title: 'Distribution address',
    detail: 'Warehouse / dispatch address to be confirmed by Jogy Products.',
  },
  {
    id: 'hours',
    icon: Clock,
    title: 'Opening hours',
    detail: 'Business hours to be confirmed by Jogy Products.',
  },
] as const;

/**
 * W11 — Contact page.
 * Does not publish unverified phone numbers, emails, street addresses, or opening hours.
 */
export default function ContactPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: 'Contact' }]} />

      <section className="mt-4 rounded-card border border-sand bg-white p-6 shadow-level-1 sm:p-8">
        <StatusChip tone="watch" label="Contact Details Pending Confirmation" size="md" />
        <h1 className="mt-3 text-h1 font-bold text-charcoal">Contact Jogy Products</h1>
        <p className="mt-2 max-w-2xl text-body text-charcoal">
          For retail shop stocking, supermarket supply, or bulk festival gift packs, send your
          request through our trade enquiry page. For existing online orders, use the private
          tracking link sent in your order SMS.
        </p>
      </section>

      <section aria-labelledby="channels-heading" className="mt-8">
        <h2 id="channels-heading" className="text-h2 font-semibold text-charcoal">
          Direct contact channels
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {CONTACT_CHANNELS.map(({ id, icon: Icon, title, detail }) => (
            <article key={id} className="rounded-card border border-sand bg-white p-6">
              <div className="flex items-center gap-2 text-brand-deep">
                <Icon aria-hidden="true" className="h-5 w-5" />
                <h3 className="text-h3 font-semibold text-charcoal">{title}</h3>
              </div>
              <p className="mt-2 text-body text-stone">{detail}</p>
            </article>
          ))}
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
