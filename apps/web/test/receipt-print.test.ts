import { describe, expect, it } from 'vitest';
import {
  RECEIPT_WIDTH,
  buildReceiptPrintDocument,
  buildReprintText,
  escapeHtml,
  formatReprintStamp,
} from '../lib/receipt-print';

const AT = new Date('2026-12-08T09:02:00Z'); // 14:32 in Colombo (+05:30)

describe('formatReprintStamp', () => {
  it('stamps the business time zone, not the server’s', () => {
    expect(formatReprintStamp(AT)).toBe('2026-12-08 14:32');
  });

  it('prints midnight as 00:xx rather than 24:xx', () => {
    // 18:35 UTC is 00:05 the next day in Colombo.
    expect(formatReprintStamp(new Date('2026-12-08T18:35:00Z'))).toBe('2026-12-09 00:05');
  });
});

describe('buildReprintText', () => {
  const body = 'RECEIPT BODY\nLINE TWO';
  const out = buildReprintText({ thermalText: body, reprintedAt: AT, reprintedBy: 'Nimal' });

  it('keeps M5’s receipt text untouched in the middle', () => {
    expect(out).toContain(body);
  });

  it('marks the copy at the top AND the bottom, because paper gets torn', () => {
    const lines = out.split('\n');
    const markerLines = lines.filter((l) => l.includes('REPRINT — NOT THE ORIGINAL'));
    expect(markerLines).toHaveLength(2);
    // One before the body, one after.
    const bodyAt = lines.indexOf('RECEIPT BODY');
    const markerAt = lines.map((l, i) => (l.includes('REPRINT') ? i : -1)).filter((i) => i >= 0);
    expect(markerAt[0]).toBeLessThan(bodyAt);
    expect(markerAt[1]).toBeGreaterThan(bodyAt);
  });

  it('records when and by whom, so a disputed copy can be traced', () => {
    expect(out).toContain('2026-12-08 14:32 by Nimal');
  });

  it('never exceeds the thermal column count', () => {
    for (const line of out.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(RECEIPT_WIDTH);
    }
  });
});

describe('escapeHtml', () => {
  it('escapes everything that could close a tag or an attribute', () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe(
      '&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;',
    );
  });
});

describe('buildReceiptPrintDocument', () => {
  it('carries the receipt as preformatted text and nothing of the page', () => {
    const doc = buildReceiptPrintDocument('A  B\nC');
    expect(doc).toContain('<pre>A  B\nC</pre>');
    expect(doc).toContain('@page');
  });

  it('cannot be broken out of by receipt content', () => {
    // A shop name is server data, but it reaches this string, so it must not be trusted.
    const doc = buildReceiptPrintDocument('</pre><script>alert(1)</script>', 'Receipt </title>');
    expect(doc).not.toContain('<script>');
    expect(doc).toContain('&lt;script&gt;');
    expect(doc).toContain('&lt;/pre&gt;');
    // Exactly one real <pre> element: the injected closing tag did not open a second one.
    expect(doc.split('<pre>')).toHaveLength(2);
    expect(doc.split('</pre>')).toHaveLength(2);
    expect(doc).not.toContain('<title>Receipt </title>');
  });
});
