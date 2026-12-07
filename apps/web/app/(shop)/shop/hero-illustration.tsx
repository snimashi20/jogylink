// Client only because the @jogylink/ui entry point also exports hook-using components, which a
// server component may not import. The drawing itself has no state.
'use client';

import type { ReactNode } from 'react';
import { SweetShapes } from '@jogylink/ui';

const { Kavum, Diamond, Slab, Toffee } = SweetShapes;

/** Draws a shared sweet shape at (x, y), scaled up for the hero. */
function At({ x, y, s, children }: { x: number; y: number; s: number; children: ReactNode }) {
  return <g transform={`translate(${x} ${y}) scale(${s})`}>{children}</g>;
}

function Star({ x, y, r, className }: { x: number; y: number; r: number; className: string }) {
  const k = r * 0.25;
  return (
    <path
      d={`M${x} ${y - r} Q${x + k} ${y - k} ${x + r} ${y} Q${x + k} ${y + k} ${x} ${y + r} Q${x - k} ${y + k} ${x - r} ${y} Q${x - k} ${y - k} ${x} ${y - r}Z`}
      className={className}
    />
  );
}

/**
 * W1 hero: a brass tray of Sri Lankan sweets, drawn, until the shop adds a real photo at
 * public/home/hero.jpg. Brand and neutral tokens only.
 */
export function HeroIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 400"
      role="img"
      aria-label="Illustration: a brass tray of kalu dodol, aluwa, kavum and toffee"
      className={className}
    >
      {/* sun-like backdrop */}
      <circle cx={200} cy={190} r={170} className="fill-background" />
      <circle
        cx={200}
        cy={190}
        r={150}
        fill="none"
        strokeWidth={3}
        strokeDasharray="2 12"
        strokeLinecap="round"
        className="stroke-gold"
      />

      {/* tray shadow, rim, brass */}
      <ellipse cx={200} cy={300} rx={170} ry={44} className="fill-foreground/15" />
      <ellipse cx={200} cy={284} rx={168} ry={52} className="fill-accent-foreground" />
      <ellipse cx={200} cy={276} rx={158} ry={46} className="fill-gold" />
      <ellipse
        cx={200}
        cy={276}
        rx={128}
        ry={34}
        fill="none"
        strokeWidth={2}
        strokeDasharray="6 6"
        className="stroke-accent-foreground/35"
      />

      {/* back row: dodol slabs, kavum pile, aluwa */}
      <At x={110} y={244} s={1.5}>
        <Slab x={0} y={8} />
        <Slab x={10} y={-12} />
      </At>
      <At x={200} y={232} s={1.45}>
        <Kavum x={-22} y={10} />
        <Kavum x={22} y={10} />
        <Kavum x={0} y={-18} />
      </At>
      <At x={296} y={250} s={1.35}>
        <Diamond x={-12} y={6} />
        <Diamond x={18} y={-10} />
      </At>

      {/* front row: wrapped toffees */}
      <At x={140} y={300} s={1.3}>
        <Toffee x={0} y={0} wrap="fill-primary" />
      </At>
      <At x={262} y={304} s={1.3}>
        <Toffee x={0} y={0} wrap="fill-accent-foreground" />
      </At>
      <At x={206} y={318} s={1.1}>
        <Toffee x={0} y={0} wrap="fill-primary" />
      </At>

      {/* sparkles */}
      <Star x={78} y={96} r={16} className="fill-gold" />
      <Star x={332} y={78} r={12} className="fill-primary" />
      <Star x={352} y={168} r={8} className="fill-gold" />
      <Star x={52} y={176} r={7} className="fill-primary/70" />
    </svg>
  );
}
