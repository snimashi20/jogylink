import { Sparkles } from 'lucide-react';

/** Seasonal notice above "Our sweets". The text lives in lib/shop-home-content.ts; empty hides it. */
export function SeasonalBanner({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <aside
      aria-label="Seasonal notice"
      className="relative mb-8 flex items-center gap-4 overflow-hidden rounded-modal bg-gold px-5 py-4 text-foreground shadow-level-2"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card/70">
        <Sparkles className="h-6 w-6 text-accent-foreground" aria-hidden="true" />
      </span>
      <p className="text-h3 font-bold sm:text-h2">{text}</p>
    </aside>
  );
}
