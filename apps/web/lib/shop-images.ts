import 'server-only';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { WebProduct } from '@jogylink/shared';
import type { ShopProduct } from './shop-products';

/**
 * Real photos for the public website, dropped into apps/web/public by the shop (M8).
 *
 * The product API has no image field yet (the contract is M1's and frozen), so a product photo
 * is found by SKU instead: public/product-photos/<sku>.webp|jpg|jpeg|png (case-insensitive).
 * A product without one gets the illustrated placeholder. Read per request, so a new photo shows
 * up without a rebuild in dev; in production, deploy it with the app.
 */
const PUBLIC_DIR = () => join(process.cwd(), 'public');
const PHOTO_EXTENSIONS = ['webp', 'jpg', 'jpeg', 'png'];
const SAFE_SKU = /^[A-Za-z0-9_-]+$/;

export const PRODUCT_PHOTO_DIR = 'product-photos';
export const HERO_PHOTO_PATH = '/home/hero.jpg';

/** Lower-cased file name -> real file name, or empty when the folder does not exist. */
function listPhotos(dir: string): Map<string, string> {
  try {
    return new Map(readdirSync(dir).map((f) => [f.toLowerCase(), f]));
  } catch {
    return new Map();
  }
}

export function withPhotos(
  products: WebProduct[],
  publicDir: string = PUBLIC_DIR(),
): ShopProduct[] {
  const photos = listPhotos(join(publicDir, PRODUCT_PHOTO_DIR));
  return products.map((p) => {
    let imageUrl: string | null = null;
    if (SAFE_SKU.test(p.sku)) {
      for (const ext of PHOTO_EXTENSIONS) {
        const file = photos.get(`${p.sku.toLowerCase()}.${ext}`);
        if (file) {
          imageUrl = `/${PRODUCT_PHOTO_DIR}/${encodeURIComponent(file)}`;
          break;
        }
      }
    }
    return { ...p, imageUrl };
  });
}

/** "/home/hero.jpg" when the shop has added a hero photo, otherwise null (show the illustration). */
export function heroPhotoUrl(publicDir: string = PUBLIC_DIR()): string | null {
  return existsSync(join(publicDir, HERO_PHOTO_PATH)) ? HERO_PHOTO_PATH : null;
}
