'use client';

import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { Button } from '@jogylink/ui';
import { downloadReportPdf } from '../../../lib/report-pdf';

/**
 * "Download PDF" builds a real PDF file of the report cards on screen, for the date range that is
 * showing. "Print" is kept as a second way, for people who would rather use the printer dialog.
 */
export function PrintButton({
  title,
  rangeLabel,
  filename,
}: {
  title: string;
  rangeLabel: string;
  filename: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDownload() {
    const root = document.querySelector<HTMLElement>('[data-pdf-root]');
    if (!root) return;
    setBusy(true);
    setError(null);
    try {
      await downloadReportPdf({ root, title, rangeLabel, filename });
    } catch {
      setError('Could not make the PDF. Try again, or use Print and choose "Save as PDF".');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="print:hidden">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print
        </Button>
        <Button onClick={onDownload} loading={busy} loadingLabel="Making PDF…">
          <Download className="h-4 w-4" aria-hidden="true" />
          Download PDF
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 max-w-xs text-right text-caption text-alarm">
          {error}
        </p>
      )}
    </div>
  );
}
