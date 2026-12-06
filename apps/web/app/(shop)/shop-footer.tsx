import Link from 'next/link';
import { Banknote, MapPin, MessageCircle, Phone, Truck } from 'lucide-react';
import { WEB_DELIVERY_CHARGE } from '@jogylink/shared';
import { formatRs } from '../../lib/format';
import { mapsHref, shopContact, telHref, whatsappHref } from '../../lib/shop-contact';
import { WaveEdge } from './shop/decorations';

const linkClass =
  'font-semibold text-white underline-offset-4 hover:text-gold hover:underline focus-visible:outline-2 focus-visible:outline-gold';

/**
 * Footer on every public shop page (M8). Address, phone and WhatsApp come from .env and are
 * left out when not set. Our Story and Contact are M2's pages (W10, W11); the links point at the
 * routes they are expected to live at.
 */
export function ShopFooter() {
  const { phone, whatsapp, address } = shopContact();

  return (
    <footer className="mt-20">
      <WaveEdge className="block h-8 w-full text-charcoal sm:h-12" />
      <div className="bg-charcoal text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-8 pb-12 sm:grid-cols-2 lg:grid-cols-4">
          <section aria-labelledby="footer-about">
            <h2 id="footer-about" className="text-h2 font-extrabold tracking-tight uppercase">
              Jogy <span className="text-gold">Products</span>
            </h2>
            <p className="mt-3 text-body leading-relaxed text-white/85">
              Traditional Sri Lankan sweets from Hikkaduwa: kalu dodol, aluwa, kavum, toffee and
              more.
            </p>
            <nav aria-label="About us" className="mt-4">
              <ul className="flex flex-col gap-2 text-body">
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
              </ul>
            </nav>
          </section>

          {address && (
            <section aria-labelledby="footer-visit">
              <h2 id="footer-visit" className="text-h3 font-bold text-gold">
                Visit us
              </h2>
              <address className="mt-3 flex items-start gap-2 text-body leading-relaxed text-white/85 not-italic">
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

          {(phone || whatsapp) && (
            <section aria-labelledby="footer-contact">
              <h2 id="footer-contact" className="text-h3 font-bold text-gold">
                Talk to us
              </h2>
              <ul className="mt-3 flex flex-col gap-3 text-body">
                {phone && (
                  <li className="flex items-center gap-2">
                    <Phone className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                    <span className="text-white/85">Call</span>
                    <a href={telHref(phone)} className={`${linkClass} tabular-nums`}>
                      {phone.display}
                    </a>
                  </li>
                )}
                {whatsapp && (
                  <li className="flex items-center gap-2">
                    <MessageCircle className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                    <span className="text-white/85">WhatsApp</span>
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
              </ul>
            </section>
          )}

          <section aria-labelledby="footer-delivery">
            <h2 id="footer-delivery" className="text-h3 font-bold text-gold">
              Delivery
            </h2>
            <ul className="mt-3 flex flex-col gap-3 text-body text-white/85">
              <li className="flex items-start gap-2">
                <Truck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                <span>
                  Courier to your door:{' '}
                  <strong className="font-semibold text-white tabular-nums">
                    {formatRs(WEB_DELIVERY_CHARGE)}
                  </strong>{' '}
                  per order
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Banknote className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                <span>Cash on Delivery: pay the courier when it arrives</span>
              </li>
            </ul>
          </section>
        </div>
        <p className="border-t border-white/15 px-4 py-5 text-center text-caption text-white/75">
          © {new Date().getFullYear()} Jogy Products · Hikkaduwa, Sri Lanka
        </p>
      </div>
    </footer>
  );
}
