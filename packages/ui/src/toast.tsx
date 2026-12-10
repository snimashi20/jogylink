'use client';

import { AlertTriangle, CircleCheck, CircleX, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { Toaster, toast as sonnerToast } from 'sonner';

/**
 * C11 — Toast (UI Design Guide, section 5).
 *
 * A short confirmation that something happened, for the cases where putting the message in the
 * page would be worse: "Payment recorded", "Shop saved". Not for anything the user must act on
 * — a toast is gone in a few seconds and cannot be relied on to have been read.
 *
 * ## Scope: web only
 *
 * `@jogylink/ui` is DOM. The POS app is React Native and shows its own in-app notices.
 *
 * ## Tones, and why the error one does not expire
 *
 * The four tones reuse the status meanings from `tokens.css`, so a green toast and a green
 * `StatusChip` mean the same thing. Durations differ on purpose:
 *
 * - `success` and `info` disappear on their own. Nothing is lost if they are missed.
 * - `warning` stays longer, because it usually asks the reader to look at something.
 * - `error` does not expire at all. An error that fades out is an error nobody read, and the
 *   user is left believing an action succeeded when it failed. It must be dismissed.
 */

export type ToastTone = 'success' | 'warning' | 'error' | 'info';

const TONE_STYLE: Record<ToastTone, { icon: ReactNode; className: string; durationMs: number }> = {
  success: {
    icon: <CircleCheck className="h-4 w-4 text-safe" />,
    className: 'border-safe/30 bg-white text-charcoal',
    durationMs: 4000,
  },
  info: {
    icon: <Info className="h-4 w-4 text-info" />,
    className: 'border-info/30 bg-white text-charcoal',
    durationMs: 4000,
  },
  warning: {
    icon: <AlertTriangle className="h-4 w-4 text-act" />,
    className: 'border-act/40 bg-white text-charcoal',
    durationMs: 8000,
  },
  error: {
    icon: <CircleX className="h-4 w-4 text-alarm" />,
    className: 'border-alarm/40 bg-white text-charcoal',
    // Never auto-dismissed. See the note above.
    durationMs: Number.POSITIVE_INFINITY,
  },
};

export interface ToastOptions {
  /** A sentence under the title, when the title alone is not enough. */
  description?: string;
  /** Overrides the tone's default. `Infinity` keeps it until dismissed. */
  durationMs?: number;
  /** One action, e.g. Undo. Keep the label to a verb or two. */
  action?: { label: string; onClick: () => void };
}

function show(tone: ToastTone, title: string, options: ToastOptions = {}): string | number {
  const style = TONE_STYLE[tone];
  return sonnerToast(title, {
    description: options.description,
    icon: <span aria-hidden="true">{style.icon}</span>,
    duration: options.durationMs ?? style.durationMs,
    action: options.action
      ? { label: options.action.label, onClick: options.action.onClick }
      : undefined,
    classNames: {
      toast: `rounded-card border shadow-level-2 ${style.className}`,
      title: 'text-body font-semibold',
      description: 'text-caption text-stone',
      actionButton: 'text-caption font-semibold text-brand',
    },
  });
}

/**
 * Raise a toast. Requires a `<ToastHost />` mounted once in the layout; without one the call is
 * silently dropped, which is why the host is part of the shell rather than left to each page.
 */
export const toast = {
  success: (title: string, options?: ToastOptions) => show('success', title, options),
  warning: (title: string, options?: ToastOptions) => show('warning', title, options),
  error: (title: string, options?: ToastOptions) => show('error', title, options),
  info: (title: string, options?: ToastOptions) => show('info', title, options),
  /** Dismiss one toast by the id `show` returned, or all of them when given nothing. */
  dismiss: (id?: string | number) => sonnerToast.dismiss(id),
};

export interface ToastHostProps {
  /** Default bottom-right on desktop; sonner moves it full-width on narrow screens. */
  position?: 'top-center' | 'top-right' | 'bottom-center' | 'bottom-right';
  className?: string;
}

export function ToastHost({ position = 'bottom-right', className }: ToastHostProps) {
  return (
    <Toaster
      position={position}
      className={className}
      // Explicit: JogyLink has one light palette, and there is no ThemeProvider in the app, so
      // asking next-themes (what shadcn's Toaster does) would only guess from the OS.
      theme="light"
      // We style every toast ourselves in TONE_STYLE; sonner's own colours would fight ours.
      richColors={false}
      closeButton
      // The error tone never expires, so a reader must always have a way to clear it.
      toastOptions={{ closeButton: true }}
      gap={8}
    />
  );
}
