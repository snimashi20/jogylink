import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { WEB_DELIVERY_CHARGE } from '@jogylink/shared';
import { formatRs } from '../../../lib/format';
import { POLICY } from '../../../lib/policies';
import { pageMetadata } from '../../../lib/seo';
import { shopContact, telHref, whatsappHref } from '../../../lib/shop-contact';
import { Breadcrumb } from '../shop-ui';

export const metadata: Metadata = pageMetadata({
  title: 'Delivery, returns and privacy · Jogy Products',
  description:
    'How Jogy Products delivers your sweets, how to cancel an order, what to do if an item arrives damaged or wrong, and how we use your details.',
  path: '/policies',
});

const SECTIONS = [
  { id: 'delivery', title: 'Delivery' },
  { id: 'cancellations', title: 'Cancelling an order' },
  { id: 'returns', title: 'Damaged, wrong or missing items' },
  { id: 'refunds', title: 'Refunds' },
  { id: 'food-safety', title: 'Freshness and food safety' },
  { id: 'privacy', title: 'Your details and privacy' },
] as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 rounded-card border border-sand bg-white p-6 shadow-level-1"
    >
      <h2 id={`${id}-title`} className="text-h2 font-bold text-charcoal">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-body leading-relaxed text-charcoal">{children}</div>
    </section>
  );
}

/**
 * Delivery, cancellation, returns, refunds and privacy for website customers (M8).
 * Written for FOOD: an opened pack cannot come back, and a problem must be reported quickly
 * with a photo. The numbers come from lib/policies.ts; nothing here promises a delivery time
 * or delivery area, which the courier contract has not confirmed yet.
 */
export default function PoliciesPage() {
  const { phone, whatsapp } = shopContact();
  const hours = POLICY.reportWithinHours;

  const contactUs = (
    <>
      {phone || whatsapp ? (
        <>
          {phone ? (
            <>
              call{' '}
              <a href={telHref(phone)} className="font-semibold text-brand underline">
                {phone.display}
              </a>
            </>
          ) : null}
          {phone && whatsapp ? ' or ' : null}
          {whatsapp ? (
            <>
              WhatsApp{' '}
              <a
                href={whatsappHref(whatsapp)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brand underline"
              >
                {whatsapp.display}
              </a>
            </>
          ) : null}
        </>
      ) : (
        <Link href="/contact" className="font-semibold text-brand underline">
          contact us
        </Link>
      )}
    </>
  );

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: 'Policies' }]} />

      <h1 className="mt-4 text-h1 font-bold text-charcoal">Delivery, returns and privacy</h1>
      <p className="mt-1 text-caption text-stone">Last updated {POLICY.lastUpdated}</p>

      <nav aria-label="On this page" className="mt-4">
        <ul className="flex flex-wrap gap-2">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="inline-block rounded-full border border-sand bg-white px-3 py-1 text-caption font-semibold text-charcoal hover:border-brand"
              >
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-6 space-y-6">
        <Section id="delivery" title="Delivery">
          <p>
            We send website orders by courier to the address you give at checkout. Delivery is{' '}
            <strong className="tabular-nums">{formatRs(WEB_DELIVERY_CHARGE)}</strong> per order,
            shown before you place it.
          </p>
          <p>
            We send you an SMS when you place your order, with a link to track it, and again when it
            is handed to the courier. You can also see your orders on{' '}
            <Link href="/my-orders" className="font-semibold text-brand underline">
              My orders
            </Link>{' '}
            on the device you ordered from.
          </p>
          <p>
            Pay by card when you order, or in cash to the courier when your sweets arrive. If the
            courier cannot deliver, we send you an SMS and contact you to arrange delivery.
          </p>
        </Section>

        <Section id="cancellations" title="Cancelling an order">
          <p>
            You can cancel free of charge until your order is handed to the courier. To cancel,{' '}
            {contactUs} with your order number (it starts with WO-).
          </p>
          <p>
            Once the courier has your parcel, it can no longer be cancelled. If something is wrong
            when it arrives, see the next section.
          </p>
        </Section>

        <Section id="returns" title="Damaged, wrong or missing items">
          <p>
            Because these are food products, we cannot take back an opened pack, or an item returned
            because you changed your mind.
          </p>
          <p>
            If an item arrives <strong>damaged</strong>, is the <strong>wrong item</strong>, is{' '}
            <strong>missing</strong>, or is <strong>past its expiry date</strong>, please tell us
            within <strong>{hours} hours</strong> of delivery: {contactUs}. Send:
          </p>
          <ul className="list-disc space-y-1 pl-6">
            <li>your order number;</li>
            <li>a photo of the item and its packaging;</li>
            <li>a photo of the label showing the batch and expiry date.</li>
          </ul>
          <p>
            Keep the item until we have checked it. Once confirmed, we send a replacement or refund
            that item, whichever you prefer. If the whole order was wrong, we refund the delivery
            charge too.
          </p>
        </Section>

        <Section id="refunds" title="Refunds">
          <p>
            A refund goes back the way you paid where possible: to the same card for card payments.
            For cash on delivery, we refund by bank transfer to an account you give us.
          </p>
          <p>
            We send the money within <strong>{POLICY.refundWithinWorkingDays} working days</strong>{' '}
            of approving the refund. Your bank may take a few more days to show it.
          </p>
        </Section>

        <Section id="food-safety" title="Freshness and food safety">
          <p>
            We buy from local makers and record every batch with its production and expiry dates.
            The website only sells packs with enough shelf life left for delivery and for you to
            enjoy them.
          </p>
          <p>
            Ingredients, allergens and storage instructions are printed on each pack. Please read
            them, especially if you have a food allergy, and store the sweets as the pack says.
          </p>
        </Section>

        <Section id="privacy" title="Your details and privacy">
          <p>
            At checkout we ask for your name, mobile number and delivery address, and an email
            address if you pay by card. We use them only to deliver your order, to send SMS updates
            about it, and to answer you if you contact us.
          </p>
          <ul className="list-disc space-y-1 pl-6">
            <li>
              We share your name, mobile number and address with the courier, only to deliver your
              parcel.
            </li>
            <li>Card payments are handled by PayHere. We never see or store your card number.</li>
            <li>
              We do not send promotional messages unless you have agreed to them. An order
              confirmation is not that agreement.
            </li>
            <li>
              Your tracking link is private to you. Do not share it if you do not want others to see
              your order.
            </li>
            <li>
              If you tick &ldquo;Remember my details on this device&rdquo;, they are saved in this
              browser on your device only. Remove them any time with &ldquo;Forget this
              device&rdquo; on My orders.
            </li>
          </ul>
          <p>
            To see, correct or delete the details we hold about you, {contactUs}. We handle personal
            data in line with Sri Lanka&apos;s Personal Data Protection Act.
          </p>
        </Section>
      </div>
    </main>
  );
}
