import { describe, expect, it } from 'vitest';
import {
  mailtoHref,
  mapsHref,
  parseContactEmail,
  parseContactNumber,
  shopContact,
  telHref,
  whatsappHref,
} from '../lib/shop-contact';

describe('shop-contact helper', () => {
  it('normalises Sri Lankan phone/WhatsApp numbers cleanly', () => {
    expect(parseContactNumber('0701604400')).toEqual({
      display: '0701604400',
      international: '94701604400',
    });
    expect(parseContactNumber('+94 70 160 4400')).toEqual({
      display: '+94 70 160 4400',
      international: '94701604400',
    });
    expect(parseContactNumber('')).toBeNull();
    expect(parseContactNumber('12345')).toBeNull();
  });

  it('validates contact emails cleanly', () => {
    expect(parseContactEmail('  jogyproducts@gmail.com  ')).toBe('jogyproducts@gmail.com');
    expect(parseContactEmail('')).toBeNull();
    expect(parseContactEmail('not-an-email')).toBeNull();
  });

  it('reads SHOP_PHONE, SHOP_WHATSAPP, SHOP_EMAIL and SHOP_ADDRESS from env', () => {
    expect(
      shopContact({
        SHOP_PHONE: '0701604400',
        SHOP_WHATSAPP: '0701604400',
        SHOP_EMAIL: 'jogyproducts@gmail.com',
        SHOP_ADDRESS: 'Thelwatta, Hikkaduwa',
      }),
    ).toEqual({
      phone: { display: '0701604400', international: '94701604400' },
      whatsapp: { display: '0701604400', international: '94701604400' },
      email: 'jogyproducts@gmail.com',
      address: 'Thelwatta, Hikkaduwa',
    });

    expect(shopContact({})).toEqual({
      phone: null,
      whatsapp: null,
      email: null,
      address: null,
    });
  });

  it('builds tel, whatsapp, mailto, and maps links properly', () => {
    const num = parseContactNumber('0701604400')!;
    expect(telHref(num)).toBe('tel:+94701604400');
    expect(whatsappHref(num)).toBe('https://wa.me/94701604400');
    expect(whatsappHref(num, 'Hello Jogy')).toBe('https://wa.me/94701604400?text=Hello%20Jogy');
    expect(mailtoHref('jogyproducts@gmail.com')).toBe('mailto:jogyproducts@gmail.com');
    expect(mailtoHref('jogyproducts@gmail.com', 'Trade Enquiry', 'Hello team')).toBe(
      'mailto:jogyproducts@gmail.com?subject=Trade%20Enquiry&body=Hello%20team',
    );
    expect(mapsHref('Thelwatta, Hikkaduwa')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Thelwatta%2C%20Hikkaduwa',
    );
  });
});
