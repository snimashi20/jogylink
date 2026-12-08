'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from '@jogylink/ui';
import type { SaleResponse } from '@jogylink/shared';
import { ApiError, callApi } from '../../../lib/client-api';
import { buildReceiptPrintDocument, buildReprintText } from '../../../lib/receipt-print';

interface ReceiptResponse {
  sale: SaleResponse;
  thermalText: string;
}

export interface ReceiptDialogProps {
  sale: SaleResponse;
  reprintedBy: string;
  onClose: () => void;
}

/**
 * The reprint half of A7.
 *
 * The receipt text is fetched when the dialog opens rather than sent with the list: the list
 * carries every sale on the page, and 25 fully rendered receipts is a lot of bytes for something
 * the owner opens one of.
 *
 * Printing happens in an off-screen iframe holding only the receipt, so the sidebar, the header
 * and the table cannot end up on the paper. The alternative — `window.print()` on the page with
 * `@media print` rules hiding the shell — makes every future page responsible for not leaking
 * into a receipt.
 */
export function ReceiptDialog({ sale, reprintedBy, onClose }: ReceiptDialogProps) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setText(null);
    setError(null);

    callApi<ReceiptResponse>('GET', `/sales/${sale.id}/receipt`)
      .then((res) => {
        if (!cancelled) setText(res.thermalText);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(
          e instanceof ApiError && e.message
            ? e.message
            : 'Could not load this receipt. Try again in a moment.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [sale.id]);

  // Tear the frame down with the dialog, so a closed receipt is not left in the document.
  useEffect(() => {
    return () => {
      frameRef.current?.remove();
      frameRef.current = null;
    };
  }, []);

  function print() {
    if (text === null) return;

    const stamped = buildReprintText({ thermalText: text, reprintedAt: new Date(), reprintedBy });

    const frame = document.createElement('iframe');
    // Off-screen rather than display:none: a frame with no box does not always print.
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    frame.style.left = '-9999px';
    document.body.append(frame);
    frameRef.current?.remove();
    frameRef.current = frame;

    const doc = frame.contentDocument;
    if (!doc) {
      setError('This browser would not open a print view. Copy the text instead.');
      return;
    }
    doc.open();
    doc.write(buildReceiptPrintDocument(stamped, `Receipt ${sale.receiptNo}`));
    doc.close();

    // The document must have laid out before printing, or the frame prints blank.
    const run = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    };
    if (doc.readyState === 'complete') run();
    else frame.addEventListener('load', run, { once: true });
  }

  return (
    <Modal
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={`Receipt ${sale.receiptNo}`}
      description={`${sale.shopName} · ${sale.servedByName}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {error !== null ? (
            <Button
              disabled
              disabledReason="This receipt could not be loaded, so there is nothing to print"
            >
              Print a copy
            </Button>
          ) : (
            <Button onClick={print} loading={text === null} loadingLabel="Loading…">
              Print a copy
            </Button>
          )}
        </>
      }
    >
      {error !== null ? (
        <p role="alert" className="text-body text-alarm">
          {error}
        </p>
      ) : text === null ? (
        <p role="status" className="text-body text-stone">
          Loading the receipt…
        </p>
      ) : (
        <>
          <pre className="max-h-80 overflow-auto rounded-card border border-sand bg-cream p-3 font-mono text-caption whitespace-pre text-charcoal">
            {text}
          </pre>
          <p className="mt-2 text-caption text-stone">
            A printed copy is stamped “REPRINT — not the original”, with the time and your name, so
            it cannot be mistaken for a second sale.
          </p>
        </>
      )}
    </Modal>
  );
}
