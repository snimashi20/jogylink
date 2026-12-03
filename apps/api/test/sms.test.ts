import { describe, expect, it, vi } from 'vitest';
import type { webOrders } from '@jogylink/db';
import { loadSmsConfig } from '../src/sms/sms.config';
import { LogSmsSender, TextLkSmsSender, toInternationalNumber } from '../src/sms/sms-sender';
import { orderSmsText } from '../src/web-orders/order-sms';

type OrderRow = typeof webOrders.$inferSelect;
const order = (over: Partial<OrderRow> = {}) =>
  ({
    orderNumber: 'WO-2026-00042',
    status: 'new',
    paymentMethod: 'cod',
    total: '680.00',
    courierName: null,
    trackingNumber: null,
    ...over,
  }) as OrderRow;
const URL = 'https://jogy.lk/track/abc';

describe('toInternationalNumber', () => {
  it('turns local and +94 numbers into 94XXXXXXXXX', () => {
    expect(toInternationalNumber('0771234567')).toBe('94771234567');
    expect(toInternationalNumber('+94771234567')).toBe('94771234567');
  });
});

describe('orderSmsText', () => {
  it('confirms a new order with the total and the tracking link', () => {
    expect(orderSmsText(order(), URL)).toBe(
      `Jogy Products: we received order WO-2026-00042. Total Rs 680.00, pay on delivery. Track: ${URL}`,
    );
  });

  it('names the courier and tracking number when the parcel leaves', () => {
    const text = orderSmsText(
      order({ status: 'handed_to_courier', courierName: 'Domex', trackingNumber: 'DX1' }),
      URL,
    );
    expect(text).toContain('with Domex (DX1)');
    expect(text).toContain(URL);
  });

  it('sends nothing for in-between steps, to keep SMS costs down', () => {
    for (const status of ['confirmed', 'packed', 'in_transit', 'delivered', 'returned'] as const) {
      expect(orderSmsText(order({ status }), URL)).toBeNull();
    }
  });
});

describe('TextLkSmsSender', () => {
  it('posts the Text.lk v3 request with a Bearer key and 94-format number', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ status: 'success', data: { uid: 'u1' } }), { status: 200 }),
    );
    const sender = new TextLkSmsSender('key-123', 'JogyProducts', fetchMock as typeof fetch);
    expect(await sender.send('0771234567', 'Hello')).toEqual({ ok: true, providerRef: 'u1' });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://app.text.lk/api/v3/sms/send');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
    expect(JSON.parse(String(init.body))).toEqual({
      recipient: '94771234567',
      sender_id: 'JogyProducts',
      type: 'plain',
      message: 'Hello',
    });
  });

  it('reports a gateway error or a network failure instead of throwing', async () => {
    const refused = new TextLkSmsSender(
      'k',
      'S',
      (async () =>
        new Response(JSON.stringify({ status: 'error', message: 'Low balance' }), {
          status: 200,
        })) as typeof fetch,
    );
    expect(await refused.send('0771234567', 'x')).toEqual({ ok: false, error: 'Low balance' });

    const offline = new TextLkSmsSender('k', 'S', (async () => {
      throw new Error('offline');
    }) as typeof fetch);
    expect(await offline.send('0771234567', 'x')).toEqual({ ok: false, error: 'offline' });
  });
});

describe('loadSmsConfig', () => {
  it('works with nothing set (log only) and rejects a bad website address', () => {
    expect(loadSmsConfig({}).SMS_API_KEY).toBeUndefined();
    expect(() => loadSmsConfig({ WEB_PUBLIC_URL: 'not a url' })).toThrow(/WEB_PUBLIC_URL/);
  });

  it('the log sender keeps the message so it can be checked', async () => {
    const log = new LogSmsSender();
    await log.send('0771234567', 'Hi');
    expect(log.sent).toEqual([{ to: '0771234567', message: 'Hi' }]);
  });
});
