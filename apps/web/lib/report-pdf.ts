import { layoutBlocks, pageCount } from './pdf-layout';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 12;
const CAPTURE_WIDTH_PX = 900;

export interface ReportPdfOptions {
  /** The element whose direct children are the report cards. */
  root: HTMLElement;
  title: string;
  /** For example "1 Nov 2026 to 9 Nov 2026". Printed under the title. */
  rangeLabel: string;
  filename: string;
}

/**
 * Builds a real PDF file in the browser and saves it. Each report card is photographed from a
 * clean one-column copy of the page (so layout does not depend on the window size), then laid
 * out on A4 pages without cutting a card in half. Nothing is sent to a server.
 *
 * The libraries are loaded only when the button is pressed, so they never slow the page down.
 */
export async function downloadReportPdf({ root, title, rangeLabel, filename }: ReportPdfOptions) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  // A one-column copy, off screen, at a fixed width.
  const stage = document.createElement('div');
  stage.setAttribute('aria-hidden', 'true');
  stage.style.cssText = `position:fixed;left:-10000px;top:0;width:${CAPTURE_WIDTH_PX}px;background:#fff;`;
  const copy = root.cloneNode(true) as HTMLElement;
  copy.removeAttribute('data-pdf-root');
  copy.style.display = 'block';
  Array.from(copy.children).forEach((child) => {
    (child as HTMLElement).style.marginBottom = '16px';
  });
  stage.appendChild(copy);
  document.body.appendChild(stage);

  try {
    const canvases: HTMLCanvasElement[] = [];
    for (const child of Array.from(copy.children)) {
      canvases.push(
        await html2canvas(child as HTMLElement, {
          scale: 2,
          backgroundColor: '#ffffff',
          logging: false,
        }),
      );
    }

    const contentW = PAGE_W - MARGIN * 2;
    const heights = canvases.map((c) => (c.height / c.width) * contentW);
    const placements = layoutBlocks(heights, {
      firstPageTop: 36,
      pageTop: MARGIN,
      pageBottom: PAGE_H - 16,
      gap: 4,
    });
    const pages = pageCount(placements);

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    pdf.setProperties({ title, subject: rangeLabel, creator: 'JogyLink' });

    // Heading on the first page
    pdf.setFillColor(228, 0, 43);
    pdf.rect(0, 0, PAGE_W, 5, 'F');
    pdf.setTextColor(35, 31, 32);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(20);
    pdf.text(title, MARGIN, 20);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10.5);
    pdf.setTextColor(110, 103, 96);
    pdf.text(rangeLabel, MARGIN, 27);
    pdf.text(
      `Jogy Products - made ${new Date().toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })}`,
      MARGIN,
      32,
    );

    for (let p = 2; p <= pages; p++) pdf.addPage();

    for (const place of placements) {
      const source = canvases[place.block]!;
      const pxPerMm = source.width / contentW;
      const sy = Math.round(place.sourceY * pxPerMm);
      const sh = Math.min(source.height - sy, Math.round(place.height * pxPerMm));

      const slice = document.createElement('canvas');
      slice.width = source.width;
      slice.height = sh;
      slice.getContext('2d')!.drawImage(source, 0, sy, source.width, sh, 0, 0, source.width, sh);

      pdf.setPage(place.page);
      pdf.addImage(
        slice.toDataURL('image/jpeg', 0.92),
        'JPEG',
        MARGIN,
        place.y,
        contentW,
        place.height,
      );
    }

    // Page numbers
    for (let p = 1; p <= pages; p++) {
      pdf.setPage(p);
      pdf.setFontSize(8.5);
      pdf.setTextColor(138, 129, 120);
      pdf.text(`JogyLink  |  ${title}`, MARGIN, PAGE_H - 8);
      pdf.text(`Page ${p} of ${pages}`, PAGE_W - MARGIN, PAGE_H - 8, { align: 'right' });
    }

    pdf.save(filename);
  } finally {
    stage.remove();
  }
}
