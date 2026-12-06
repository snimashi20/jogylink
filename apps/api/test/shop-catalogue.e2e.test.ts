import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products } from '@jogylink/db';
import { WebProductSchema } from '@jogylink/shared';
import { createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('GET /api/shop/products (public catalogue)', () => {
  it('needs no login and shows the RETAIL price only', async () => {
    const res = await t.http.get('/api/shop/products');
    expect(res.status).toBe(200);
    for (const p of res.body) {
      WebProductSchema.parse(p);
      expect(p).not.toHaveProperty('wholesalePrice');
      expect(p).not.toHaveProperty('retailMarkupOverride');
    }
    const kd = (res.body as { sku: string; retailPrice: number }[]).find((p) => p.sku === 'KD-250');
    expect(kd?.retailPrice).toBe(165);
  });

  it('hides inactive products', async () => {
    const [kd] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
    await t.db.update(products).set({ active: false }).where(eq(products.id, kd!.id));
    try {
      const res = await t.http.get('/api/shop/products');
      expect((res.body as { sku: string }[]).some((p) => p.sku === 'KD-250')).toBe(false);
    } finally {
      await t.db.update(products).set({ active: true }).where(eq(products.id, kd!.id));
    }
  });
});
