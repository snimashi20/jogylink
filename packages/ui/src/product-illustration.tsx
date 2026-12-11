/**
 * Friendly illustrated stand-in for a product photo (C18 Product Card, M8). Used whenever a
 * product has no photo yet, so the website never shows a broken image or "photo coming soon".
 *
 *  - The SWEET drawn comes from the product name (dodol, aluwa, kavum, athirasa, bibikkan,
 *    toffee); anything else gets a mixed plate.
 *  - The BACKGROUND colour is picked from the name, so the same product always looks the same
 *    and neighbouring cards differ.
 *  - Brand and neutral tokens only: status colours (green, amber, orange, blue) have fixed
 *    meanings and are never decoration.
 *
 * Class names are written out in full so Tailwind can see them.
 */
export type SweetKind = 'dodol' | 'aluwa' | 'kavum' | 'athirasa' | 'bibikkan' | 'toffee' | 'mixed';

const KEYWORDS: [RegExp, SweetKind][] = [
  [/dodol/i, 'dodol'],
  [/aluwa|aluva/i, 'aluwa'],
  [/kavum|kewum|kevum/i, 'kavum'],
  [/athirasa|aasmi|asmi/i, 'athirasa'],
  [/bibikkan|bibikan/i, 'bibikkan'],
  [/toff?ee/i, 'toffee'],
];

export function sweetKind(name: string): SweetKind {
  return KEYWORDS.find(([re]) => re.test(name))?.[1] ?? 'mixed';
}

const PALETTES = [
  { bg: 'fill-gold/30', dots: 'fill-gold', wrap: 'fill-primary' },
  { bg: 'fill-primary/10', dots: 'fill-primary/30', wrap: 'fill-accent-foreground' },
  { bg: 'fill-border', dots: 'fill-muted-foreground/30', wrap: 'fill-primary' },
  { bg: 'fill-gold/50', dots: 'fill-background', wrap: 'fill-accent-foreground' },
  { bg: 'fill-background', dots: 'fill-gold/60', wrap: 'fill-primary' },
] as const;

/** Small, stable string hash (FNV-1a). Same name, same colour, on server and client. */
export function nameHash(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const paletteIndex = (name: string) => nameHash(name.trim().toLowerCase()) % PALETTES.length;

// ---------- the sweets (200 x 200 canvas, plate centred at 100,128) ----------

function Kavum({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle
        cx={x}
        cy={y}
        r={24}
        className="fill-gold stroke-accent-foreground/40"
        strokeWidth={2}
      />
      <circle
        cx={x}
        cy={y - 22}
        r={7}
        className="fill-gold stroke-accent-foreground/40"
        strokeWidth={2}
      />
      <ellipse cx={x - 8} cy={y - 8} rx={8} ry={5} className="fill-card/50" />
    </g>
  );
}

function Diamond({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <polygon
        points={`${x},${y - 20} ${x + 26},${y} ${x},${y + 20} ${x - 26},${y}`}
        className="fill-background stroke-muted-foreground/70"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <polygon
        points={`${x},${y - 11} ${x + 14},${y} ${x},${y + 11} ${x - 14},${y}`}
        className="fill-border"
      />
    </g>
  );
}

function Slab({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x - 22} y={y - 12} width={44} height={24} rx={5} className="fill-foreground" />
      <rect x={x - 16} y={y - 8} width={20} height={4} rx={2} className="fill-card/25" />
    </g>
  );
}

function Toffee({ x, y, wrap }: { x: number; y: number; wrap: string }) {
  return (
    <g>
      <polygon points={`${x - 16},${y} ${x - 32},${y - 12} ${x - 32},${y + 12}`} className={wrap} />
      <polygon points={`${x + 16},${y} ${x + 32},${y - 12} ${x + 32},${y + 12}`} className={wrap} />
      <rect x={x - 18} y={y - 12} width={36} height={24} rx={10} className={wrap} />
      <rect x={x - 4} y={y - 12} width={8} height={24} className="fill-card/40" />
    </g>
  );
}

function Athirasa({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <ellipse cx={x} cy={y + 4} rx={34} ry={13} className="fill-foreground" />
      <ellipse cx={x} cy={y} rx={34} ry={13} className="fill-accent-foreground" />
      <ellipse cx={x - 10} cy={y - 3} rx={10} ry={3} className="fill-card/25" />
    </g>
  );
}

function Bibikkan({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect
        x={x - 36}
        y={y - 14}
        width={72}
        height={30}
        rx={4}
        className="fill-accent-foreground"
      />
      <rect x={x - 36} y={y - 18} width={72} height={10} rx={4} className="fill-gold" />
      {[-24, -10, 6, 20].map((dx) => (
        <circle key={dx} cx={x + dx} cy={y + 4 + (dx % 3)} r={2.5} className="fill-background" />
      ))}
    </g>
  );
}

/** The drawn sweets, for larger compositions (the website hero). Centred on x, y. */
export const SweetShapes = { Kavum, Diamond, Slab, Toffee, Athirasa, Bibikkan };

function Sweets({ kind, wrap }: { kind: SweetKind; wrap: string }) {
  switch (kind) {
    case 'kavum':
      return (
        <>
          <Kavum x={72} y={122} />
          <Kavum x={128} y={122} />
          <Kavum x={100} y={104} />
        </>
      );
    case 'aluwa':
      return (
        <>
          <Diamond x={74} y={124} />
          <Diamond x={126} y={124} />
          <Diamond x={100} y={108} />
        </>
      );
    case 'dodol':
      return (
        <>
          <Slab x={76} y={126} />
          <Slab x={124} y={126} />
          <Slab x={100} y={108} />
        </>
      );
    case 'toffee':
      return (
        <>
          <Toffee x={70} y={126} wrap={wrap} />
          <Toffee x={130} y={126} wrap={wrap} />
          <Toffee x={100} y={106} wrap={wrap} />
        </>
      );
    case 'athirasa':
      return (
        <>
          <Athirasa x={100} y={128} />
          <Athirasa x={100} y={114} />
          <Athirasa x={100} y={100} />
        </>
      );
    case 'bibikkan':
      return (
        <>
          <Bibikkan x={100} y={124} />
          <Bibikkan x={100} y={98} />
        </>
      );
    default:
      return (
        <>
          <Slab x={70} y={128} />
          <Diamond x={130} y={126} />
          <Kavum x={100} y={106} />
        </>
      );
  }
}

export type ProductIllustrationProps = {
  name: string;
  /** Spoken name of the picture. Defaults to "Illustration of <name>". */
  label?: string;
  className?: string;
};

export function ProductIllustration({ name, label, className }: ProductIllustrationProps) {
  const p = PALETTES[paletteIndex(name)]!;
  const kind = sweetKind(name);
  return (
    <svg
      viewBox="0 0 200 200"
      role="img"
      aria-label={label ?? `Illustration of ${name}`}
      data-sweet={kind}
      className={className}
    >
      <rect width={200} height={200} className={p.bg} />
      {/* scattered sugar dots */}
      {[
        [24, 30, 4],
        [168, 22, 3],
        [182, 70, 5],
        [16, 92, 3],
        [44, 176, 4],
        [176, 168, 3],
        [140, 44, 2],
        [62, 56, 2],
      ].map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} className={p.dots} />
      ))}
      {/* plate */}
      <ellipse cx={100} cy={142} rx={80} ry={26} className="fill-foreground/10" />
      <ellipse cx={100} cy={136} rx={80} ry={26} className="fill-card" />
      <ellipse cx={100} cy={134} rx={62} ry={18} className="fill-background" />
      <Sweets kind={kind} wrap={p.wrap} />
    </svg>
  );
}
