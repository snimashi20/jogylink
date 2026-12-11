import Link from 'next/link';
import { Banknote, Mail, MapPin, MessageCircle, Phone, Truck } from 'lucide-react';
import { WEB_DELIVERY_CHARGE } from '@jogylink/shared';
import { formatRs } from '../../lib/format';
import { mailtoHref, mapsHref, shopContact, telHref, whatsappHref } from '../../lib/shop-contact';
import { WaveEdge } from './shop/decorations';

const linkClass =
  'font-semibold text-primary-foreground underline-offset-4 hover:text-gold hover:underline focus-visible:outline-2 focus-visible:outline-gold';

/**
 * Footer on every public shop page (M8 / M2). Address, phone, WhatsApp and email come from
 * .env via `shopContact()` and are left out when not set.
 */
export function ShopFooter() {
  const { phone, whatsapp, email, address } = shopContact();

  return (
    <footer className="mt-20">
      <WaveEdge className="block h-8 w-full text-foreground sm:h-12" />
      <div className="bg-foreground text-primary-foreground">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-8 pb-12 sm:grid-cols-2 lg:grid-cols-4">
          <section aria-labelledby="footer-about">
            <h2 id="footer-about" className="text-h2 font-extrabold tracking-tight uppercase">
              Jogy <span className="text-gold">Products</span>
            </h2>
            <p className="mt-3 text-body leading-relaxed text-primary-foreground/85">
              We bring traditional Sri Lankan sweets from trusted local makers to shops,
              supermarkets and your door.
            </p>
            <nav aria-label="Footer" className="mt-4">
              <ul className="flex flex-col gap-2 text-body">
                <li>
                  <Link href="/catalogue" className={linkClass}>
                    Products
                  </Link>
                </li>
                <li>
                  <Link href="/gift-packs" className={linkClass}>
                    Festival &amp; gift packs
                  </Link>
                </li>
                <li>
                  <Link href="/our-story" className={linkClass}>
                    Our Story
                  </Link>
                </li>
                <li>
                  <Link href="/contact" className={linkClass}>
                    Contact
                  </Link>
                </li>
                <li>
                  <Link href="/trade-enquiry" className={linkClass}>
                    Trade enquiry
                  </Link>
                </li>
                <li>
                  <Link href="/policies" className={linkClass}>
                    Delivery, returns &amp; privacy
                  </Link>
                </li>
              </ul>
            </nav>
          </section>

          {address && (
            <section aria-labelledby="footer-visit">
              <h2 id="footer-visit" className="text-h3 font-bold text-gold">
                Visit us
              </h2>
              <address className="mt-3 flex items-start gap-2 text-body leading-relaxed text-primary-foreground/85 not-italic">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                <span>{address}</span>
              </address>
              <a
                href={mapsHref(address)}
                target="_blank"
                rel="noopener noreferrer"
                className={`mt-2 inline-block text-body ${linkClass}`}
              >
                Get directions<span className="sr-only"> (opens Google Maps)</span>
              </a>
            </section>
          )}

          {(phone || whatsapp || email) && (
            <section aria-labelledby="footer-contact">
              <h2 id="footer-contact" className="text-h3 font-bold text-gold">
                Talk to us
              </h2>
              <ul className="mt-3 flex flex-col gap-3 text-body">
                {phone && (
                  <li className="flex items-center gap-2">
                    <Phone className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                    <span className="text-primary-foreground/85">Call</span>
                    <a href={telHref(phone)} className={`${linkClass} tabular-nums`}>
                      {phone.display}
                    </a>
                  </li>
                )}
                {whatsapp && (
                  <li className="flex items-center gap-2">
                    <MessageCircle className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                    <span className="text-primary-foreground/85">WhatsApp</span>
                    <a
                      href={whatsappHref(whatsapp)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${linkClass} tabular-nums`}
                    >
                      {whatsapp.display}
                      <span className="sr-only"> (opens WhatsApp)</span>
                    </a>
                  </li>
                )}
                {email && (
                  <li className="flex items-center gap-2">
                    <Mail className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                    <span className="text-primary-foreground/85">Email</span>
                    <a href={mailtoHref(email)} className={`${linkClass} break-all`}>
                      {email}
                    </a>
                  </li>
                )}
              </ul>
            </section>
          )}

          <section aria-labelledby="footer-delivery">
            <h2 id="footer-delivery" className="text-h3 font-bold text-gold">
              Delivery
            </h2>
            <ul className="mt-3 flex flex-col gap-3 text-body text-primary-foreground/85">
              <li className="flex items-start gap-2">
                <Truck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                <span>
                  Courier to your door:{' '}
                  <strong className="font-semibold text-primary-foreground tabular-nums">
                    {formatRs(WEB_DELIVERY_CHARGE)}
                  </strong>{' '}
                  per order
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Banknote className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                <span>Pay by card online, or in cash to the courier when it arrives</span>
              </li>
            </ul>
          </section>
        </div>
        <p className="border-t border-primary-foreground/15 px-4 py-5 text-center text-caption text-primary-foreground/75">
          © {new Date().getFullYear()} Jogy Products · Sri Lanka
        </p>
      </div>
    </footer>
  );
}
