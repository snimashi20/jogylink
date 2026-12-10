/**
 * The shop's phone, WhatsApp number, email and address for the public website (M8 / M2).
 *
 * Read from the environment (SHOP_PHONE, SHOP_WHATSAPP, SHOP_EMAIL, SHOP_ADDRESS in .env) so no
 * made-up detail is ever published: a placeholder number could ring a stranger. When a value is
 * not set, the website simply leaves that line out. Server-side only when calling `shopContact()`.
 */
export type ContactNumber = {
  /** As written in .env, for people to read: "0701604400". */
  display: string;
  /** Sri Lankan number in international form without "+": "94701604400". */
  international: string;
};

export type ShopContact = {
  phone: ContactNumber | null;
  whatsapp: ContactNumber | null;
  email: string | null;
  /** SHOP_ADDRESS as written in .env; null when not set. Never hardcoded. */
  address: string | null;
};

/**
 * Accepts the ways a Sri Lankan number is usually written ("077 123 4567", "+94 77 123 4567",
 * "0094771234567") and returns null for anything that is not 9 digits after the country code.
 */
export function parseContactNumber(raw: string | undefined): ContactNumber | null {
  const display = raw?.trim();
  if (!display) return null;
  let digits = display.replace(/[\s()-]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = `94${digits.slice(1)}`;
  return /^94\d{9}$/.test(digits) ? { display, international: digits } : null;
}

/** Validates and normalises a shop contact email from the environment. */
export function parseContactEmail(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null;
}

export function shopContact(env: Record<string, string | undefined> = process.env): ShopContact {
  return {
    phone: parseContactNumber(env.SHOP_PHONE),
    whatsapp: parseContactNumber(env.SHOP_WHATSAPP),
    email: parseContactEmail(env.SHOP_EMAIL),
    address: env.SHOP_ADDRESS?.trim() || null,
  };
}

/** Google Maps search for the address, for "Get directions". */
export const mapsHref = (address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/** tel: link for a phone call. */
export const telHref = (n: ContactNumber) => `tel:+${n.international}`;

/** WhatsApp click-to-chat link (wa.me wants the number without "+"), optionally with a greeting. */
export const whatsappHref = (n: ContactNumber, message?: string) =>
  `https://wa.me/${n.international}${message ? `?text=${encodeURIComponent(message)}` : ''}`;

/** mailto: link for customer or trade email enquiries, with optional subject and prefilled body. */
export const mailtoHref = (email: string, subject?: string, body?: string) => {
  const params: string[] = [];
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`);
  if (body) params.push(`body=${encodeURIComponent(body)}`);
  return params.length > 0 ? `mailto:${email}?${params.join('&')}` : `mailto:${email}`;
};
