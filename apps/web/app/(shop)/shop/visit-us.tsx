import { Clock, MapPin, MessageCircle, Navigation, Phone } from 'lucide-react';
import { mapsHref, telHref, whatsappHref, type ShopContact } from '../../../lib/shop-contact';
import { WavePattern } from './decorations';

const WHATSAPP_GREETING = 'Hello Jogy Products, I would like to ask about your sweets.';

/**
 * "Visit or call us" on W1. Every detail comes from .env (SHOP_ADDRESS, SHOP_PHONE,
 * SHOP_WHATSAPP); a missing one is left out, and with none set the section is not shown.
 */
export function VisitUs({ contact }: { contact: ShopContact }) {
  const { address, phone, whatsapp } = contact;
  if (!address && !phone && !whatsapp) return null;

  return (
    <section aria-labelledby="visit-title" className="mx-auto max-w-6xl px-4 pt-16">
      <div className="relative overflow-hidden rounded-modal bg-brand-deep text-white shadow-level-3">
        <WavePattern id="visit-waves" className="absolute inset-0 h-full w-full text-white/10" />
        <div className="relative grid gap-8 p-6 sm:p-10 md:grid-cols-2 md:items-center">
          <div>
            <h2 id="visit-title" className="text-h1 font-extrabold sm:text-display">
              Visit or call us
            </h2>
            {address && (
              <address className="mt-5 flex items-start gap-3 text-h3 not-italic">
                <MapPin className="mt-0.5 h-6 w-6 shrink-0 text-gold" aria-hidden="true" />
                <span>{address}</span>
              </address>
            )}
            <p className="mt-4 flex items-start gap-3 text-body text-white/90">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
              Please call or WhatsApp before you visit, so we can have your sweets ready.
            </p>
          </div>

          <ul className="flex flex-col gap-3">
            {phone && (
              <li>
                <a
                  href={telHref(phone)}
                  className="flex h-14 items-center justify-center gap-3 rounded-control bg-white px-5 text-h3 font-bold text-brand-deep outline-offset-2 hover:bg-cream focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Phone className="h-5 w-5" aria-hidden="true" />
                  Call <span className="tabular-nums">{phone.display}</span>
                </a>
              </li>
            )}
            {whatsapp && (
              <li>
                <a
                  href={whatsappHref(whatsapp, WHATSAPP_GREETING)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-14 items-center justify-center gap-3 rounded-control bg-gold px-5 text-h3 font-bold text-charcoal outline-offset-2 hover:brightness-95 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  Chat on WhatsApp
                  <span className="sr-only"> (opens WhatsApp)</span>
                </a>
              </li>
            )}
            {address && (
              <li>
                <a
                  href={mapsHref(address)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 items-center justify-center gap-2 rounded-control border border-white/60 px-5 text-body font-semibold text-white outline-offset-2 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Navigation className="h-4 w-4" aria-hidden="true" />
                  Get directions
                  <span className="sr-only"> (opens Google Maps)</span>
                </a>
              </li>
            )}
          </ul>
        </div>
      </div>
    </section>
  );
}
