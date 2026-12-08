import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseContactNumber, shopContact, whatsappHref } from '../lib/shop-contact';
import { heroPhotoUrl, withPhotos } from '../lib/shop-images';
import { trackingTokenFrom } from '../lib/track-link';

const TOKEN = 'Ab3_-'.repeat(8); // 40 chars, all allowed

describe('trackingTokenFrom', () => {
  it.each([
    [`https://jogy.lk/track/${TOKEN}`],
    [`https://jogy.lk/track/${TOKEN}?placed=1`],
    [`jogy.lk/track/${TOKEN}/`],
    [`  ${TOKEN}  `],
    [`Your order: https://jogy.lk/track/${TOKEN} Thank you`],
  ])('finds the token in %s', (input) => {
    expect(trackingTokenFrom(input)).toBe(TOKEN);
  });

  it.each([
    [''],
    ['   '],
    ['WO-2026-00042'],
    ['https://jogy.lk/track/short'],
    ['https://jogy.lk/'],
  ])('rejects %j', (input) => {
    expect(trackingTokenFrom(input)).toBeNull();
  });
});

describe('parseContactNumber', () => {
  it.each([
    ['077 123 4567', '94771234567'],
    ['+94 77 123 4567', '94771234567'],
    ['0094-77-123-4567', '94771234567'],
    ['(011) 234 5678', '94112345678'],
  ])('reads %s', (raw, international) => {
    expect(parseContactNumber(raw)).toEqual({ display: raw, international });
  });

  it.each([[undefined], [''], ['12345'], ['+44 20 7946 0958'], ['call us']])(
    'ignores %j',
    (raw) => {
      expect(parseContactNumber(raw)).toBeNull();
    },
  );

  it('reads the numbers and the address from the environment', () => {
    expect(shopContact({ SHOP_PHONE: '0771234567', SHOP_ADDRESS: '  12 Sample Road  ' })).toEqual({
      phone: { display: '0771234567', international: '94771234567' },
      whatsapp: null,
      email: null,
      address: '12 Sample Road',
    });
    expect(shopContact({ SHOP_ADDRESS: '   ' }).address).toBeNull();
  });

  it('adds a greeting to the WhatsApp link only when asked', () => {
    const n = parseContactNumber('077 123 4567')!;
    expect(whatsappHref(n)).toBe('https://wa.me/94771234567');
    expect(whatsappHref(n, 'Hello Jogy')).toBe('https://wa.me/94771234567?text=Hello%20Jogy');
  });
});

describe('shop photos', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'jogy-public-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const product = (sku: string) => ({
    id: '11111111-1111-4111-8111-111111111111',
    sku,
    name: 'Kalu Dodol',
    unitType: 'piece' as const,
    retailPrice: 165,
  });

  it('finds a product photo by SKU, any case, and leaves the rest to the illustration', () => {
    mkdirSync(join(dir, 'product-photos'));
    writeFileSync(join(dir, 'product-photos', 'kd-250.JPG'), '');
    const [withPhoto, without] = withPhotos([product('KD-250'), product('AL-100')], dir);
    expect(withPhoto!.imageUrl).toBe('/product-photos/kd-250.JPG');
    expect(without!.imageUrl).toBeNull();
  });

  it('copes with no photo folder and never builds a path from an unsafe SKU', () => {
    expect(withPhotos([product('KD-250')], dir)[0]!.imageUrl).toBeNull();
    mkdirSync(join(dir, 'product-photos'));
    writeFileSync(join(dir, 'product-photos', '..jpg'), '');
    expect(withPhotos([product('.')], dir)[0]!.imageUrl).toBeNull();
  });

  it('uses the hero photo only when the file is there', () => {
    expect(heroPhotoUrl(dir)).toBeNull();
    mkdirSync(join(dir, 'home'));
    writeFileSync(join(dir, 'home', 'hero.jpg'), '');
    expect(heroPhotoUrl(dir)).toBe('/home/hero.jpg');
  });
});
