import { describe, expect, it } from 'vitest';
import { layoutBlocks, pageCount, reportFilename } from '../lib/pdf-layout';

const opts = { firstPageTop: 36, pageTop: 12, pageBottom: 281, gap: 4 };

describe('layoutBlocks', () => {
  it('stacks blocks on the first page, below the heading', () => {
    const p = layoutBlocks([50, 50], opts);
    expect(p).toEqual([
      { block: 0, page: 1, y: 36, height: 50, sourceY: 0 },
      { block: 1, page: 1, y: 90, height: 50, sourceY: 0 },
    ]);
  });

  it('moves a block that does not fit to the next page, whole', () => {
    const p = layoutBlocks([150, 150], opts);
    expect(p[1]).toMatchObject({ block: 1, page: 2, y: 12, height: 150, sourceY: 0 });
    expect(pageCount(p)).toBe(2);
  });

  it('cuts a block taller than a page into slices that add up to its height', () => {
    const p = layoutBlocks([600], opts);
    expect(p.map((s) => s.page)).toEqual([1, 2, 3]);
    expect(p.reduce((sum, s) => sum + s.height, 0)).toBeCloseTo(600);
    expect(p.map((s) => s.sourceY)).toEqual([0, 245, 514]);
    expect(p[0]).toMatchObject({ page: 1, y: 36 });
  });

  it('starts the block after a tall one on a fresh position below it', () => {
    const p = layoutBlocks([600, 40], opts);
    const last = p[p.length - 1]!;
    expect(last).toMatchObject({ block: 1, page: 3 });
    expect(last.y).toBeGreaterThan(12);
  });

  it('has one page for no blocks at all', () => {
    expect(pageCount(layoutBlocks([], opts))).toBe(1);
  });
});

describe('reportFilename', () => {
  it('names a range and a single day', () => {
    expect(reportFilename('2026-11-01', '2026-11-09')).toBe(
      'jogylink-report-2026-11-01-to-2026-11-09.pdf',
    );
    expect(reportFilename('2026-11-09', '2026-11-09')).toBe('jogylink-report-2026-11-09.pdf');
  });
});
