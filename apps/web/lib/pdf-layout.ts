/**
 * Page maths for the report PDF, kept apart from the browser code so it can be tested.
 *
 * Blocks (one per report card) are placed top to bottom. A block that does not fit in the space
 * left moves to the next page whole; one taller than a whole page is cut into page-sized slices.
 * All sizes are in millimetres.
 */
export interface Placement {
  /** Which block this piece belongs to. */
  block: number;
  /** 1-based page number. */
  page: number;
  /** Where the piece starts on the page, from the top edge. */
  y: number;
  /** How tall the piece is on the page. */
  height: number;
  /** Which part of the block this piece shows (from the block's top), same units as `height`. */
  sourceY: number;
}

export interface LayoutOptions {
  /** Where the first block starts on page 1 (leaves room for the heading). */
  firstPageTop: number;
  /** Where blocks start on every later page. */
  pageTop: number;
  /** The lowest a block may reach on a page. */
  pageBottom: number;
  /** Space between blocks. */
  gap: number;
}

/** Do not start a cut-up block in less space than this (mm): begin on a fresh page instead. */
const MIN_SLICE = 40;

export function layoutBlocks(heights: readonly number[], o: LayoutOptions): Placement[] {
  const out: Placement[] = [];
  let page = 1;
  let y = o.firstPageTop;

  heights.forEach((h, block) => {
    const fullPage = o.pageBottom - o.pageTop;
    if (h <= fullPage) {
      if (y + h > o.pageBottom) {
        page += 1;
        y = o.pageTop;
      }
      out.push({ block, page, y, height: h, sourceY: 0 });
      y += h + o.gap;
      return;
    }
    // Too tall for any page: fill what is left of this page (unless that is a sliver), then
    // continue on fresh pages, cutting it into slices.
    if (o.pageBottom - y < MIN_SLICE) {
      page += 1;
      y = o.pageTop;
    }
    let done = 0;
    while (done < h) {
      const room = o.pageBottom - y;
      const slice = Math.min(room, h - done);
      out.push({ block, page, y, height: slice, sourceY: done });
      done += slice;
      y += slice + o.gap;
      if (done < h) {
        page += 1;
        y = o.pageTop;
      }
    }
  });

  return out;
}

export function pageCount(placements: readonly Placement[]): number {
  return placements.reduce((max, p) => Math.max(max, p.page), 1);
}

/** "jogylink-report-2026-11-11-to-2026-12-10.pdf" */
export function reportFilename(from: string, to: string): string {
  return from === to ? `jogylink-report-${from}.pdf` : `jogylink-report-${from}-to-${to}.pdf`;
}
