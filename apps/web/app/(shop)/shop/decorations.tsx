/**
 * Decorative SVGs for the W1 home page: a palm frond and coastal waves (Hikkaduwa is on the
 * coast). All aria-hidden: they carry no information. Brand and neutral tokens only.
 */

/** Points along a quadratic curve, with the unit normal, for laying out palm leaflets. */
function frondLeaflets(count: number) {
  const [p0, p1, p2] = [
    [-30, 330],
    [150, 210],
    [360, 40],
  ] as const;
  const lines: string[] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0];
    const y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1];
    const dx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
    const dy = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
    const len = Math.hypot(dx, dy);
    const [tx, ty] = [dx / len, dy / len];
    const leaf = 95 - 60 * t; // long at the base, short at the tip
    for (const side of [1, -1]) {
      // swept back along the stem at about 50 degrees
      const ex = x + leaf * (-0.64 * tx + side * 0.77 * -ty);
      const ey = y + leaf * (-0.64 * ty + side * 0.77 * tx);
      lines.push(`M${x.toFixed(1)} ${y.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)}`);
    }
  }
  return lines.join(' ');
}

const LEAFLETS = frondLeaflets(16);

export function PalmFrond({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 360" aria-hidden="true" focusable="false" className={className}>
      <g fill="none" strokeLinecap="round" className="stroke-current">
        <path d="M-30 330 Q150 210 360 40" strokeWidth={5} />
        <path d={LEAFLETS} strokeWidth={4} />
      </g>
    </svg>
  );
}

/** Repeating wave lines, to fill any box. `id` must be unique on the page. */
export function WavePattern({ id, className }: { id: string; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" className={className}>
      <defs>
        <pattern id={id} width={96} height={28} patternUnits="userSpaceOnUse">
          <path
            d="M0 14 Q24 2 48 14 T96 14"
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            className="stroke-current"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/** A soft wave edge between two bands; the wave is drawn in the current text colour. */
export function WaveEdge({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1440 48"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        d="M0 30 C 180 6 360 6 540 24 S 900 46 1080 26 S 1340 6 1440 22 V48 H0 Z"
        className="fill-current"
      />
    </svg>
  );
}

/** Four-point sparkle, used as a separator and in the hero. */
export function Sparkle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <path
        d="M12 0 C13 8 16 11 24 12 C16 13 13 16 12 24 C11 16 8 13 0 12 C8 11 11 8 12 0Z"
        className="fill-current"
      />
    </svg>
  );
}
