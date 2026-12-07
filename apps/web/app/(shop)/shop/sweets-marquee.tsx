'use client';

import { Pause, Play } from 'lucide-react';
import { useState } from 'react';
import { Sparkle } from './decorations';
import styles from './home.module.css';

const COPIES = 4; // enough to fill a wide screen twice over; see home.module.css

/**
 * Slow scrolling strip of sweet names under the hero. Screen readers get the list once; the
 * repeated copies are hidden from them. Moving content that runs longer than 5 seconds needs a
 * way to stop it (WCAG 2.2.2), hence the pause button; it is not shown when the visitor's
 * reduced-motion setting already stops the strip.
 */
export function SweetsMarquee({ sweets }: { sweets: string[] }) {
  const [paused, setPaused] = useState(false);

  const items = (copy: number) =>
    sweets.map((s) => (
      <li key={`${copy}-${s}`} className="flex items-center gap-6 pr-6">
        <span className="text-h2 font-bold tracking-wide whitespace-nowrap uppercase">{s}</span>
        <Sparkle className="h-4 w-4 text-gold" />
      </li>
    ));

  return (
    <section
      aria-label="Sweets we deliver"
      className="relative overflow-hidden bg-primary py-4 text-primary-foreground"
    >
      <div
        className={[styles.marqueeTrack, paused ? styles.marqueePaused : '']
          .filter(Boolean)
          .join(' ')}
        data-paused={paused || undefined}
      >
        {Array.from({ length: COPIES }, (_, copy) => (
          <ul key={copy} className="flex shrink-0" aria-hidden={copy > 0 || undefined}>
            {items(copy)}
          </ul>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-linear-to-l from-primary to-transparent motion-reduce:hidden" />
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-pressed={paused}
        className="absolute top-1/2 right-3 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-accent-foreground text-primary-foreground outline-offset-2 hover:bg-foreground focus-visible:outline-2 focus-visible:outline-primary-foreground motion-reduce:hidden"
      >
        {paused ? (
          <Play className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Pause className="h-4 w-4" aria-hidden="true" />
        )}
        <span className="sr-only">Pause the moving list of sweets</span>
      </button>
    </section>
  );
}
