'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import { ProductIllustration } from '@jogylink/ui';

/** Fades and lifts its content in the first time it scrolls into view. */
export function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof IntersectionObserver === 'undefined' ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`transition-all duration-700 ease-out motion-reduce:transition-none ${seen ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'}`}
    >
      {children}
    </div>
  );
}

/* ---------- Hero: sweets that drift, bob and lean toward the mouse ---------- */
const FLOATERS = [
  { n: 'Kavum', x: '4%', y: '14%', s: 120, d: 22, rot: -8, cls: 'hidden md:block' },
  { n: 'Aluwa', x: '86%', y: '10%', s: 104, d: 30, rot: 10, cls: 'hidden md:block' },
  { n: 'Kalu Dodol', x: '5%', y: '64%', s: 92, d: 36, rot: 6, cls: '' },
  { n: 'Athirasa', x: '82%', y: '62%', s: 124, d: 16, rot: -6, cls: '' },
  { n: 'Toffee', x: '45%', y: '3%', s: 64, d: 44, rot: 12, cls: 'hidden lg:block' },
  { n: 'Bibikkan', x: '64%', y: '82%', s: 80, d: 28, rot: -12, cls: 'hidden md:block' },
] as const;

const SPRINKLES = Array.from({ length: 18 }, (_, i) => ({
  left: `${(i * 53 + 7) % 100}%`,
  size: 5 + (i % 3) * 3,
  dur: 8 + (i % 5) * 2,
  delay: -(i * 1.3),
  colour: ['#f2a900', '#e4002b66', '#ffffff'][i % 3]!,
}));

export function FloatingSweets() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty('--mx', String((e.clientX / window.innerWidth - 0.5) * 2));
        el.style.setProperty('--my', String((e.clientY / window.innerHeight - 0.5) * 2));
      });
    };
    window.addEventListener('pointermove', move);
    return () => {
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ '--mx': 0, '--my': 0 } as CSSProperties}
    >
      {SPRINKLES.map((p, i) => (
        <span
          key={i}
          className="af-sprinkle"
          style={{
            left: p.left,
            width: p.size,
            height: p.size,
            background: p.colour,
            animationDuration: `${p.dur}s`,
            animationDelay: `${p.delay}s`,
          }}
        />
      ))}
      {FLOATERS.map((f, i) => (
        <div
          key={f.n}
          className={`absolute ${f.cls}`}
          style={{
            left: f.x,
            top: f.y,
            transform: `translate3d(calc(var(--mx) * ${f.d}px), calc(var(--my) * ${f.d}px), 0)`,
            transition: 'transform 0.3s ease-out',
          }}
        >
          <div
            className="animate-float scale-75 overflow-hidden rounded-full border-4 border-white shadow-level-3 sm:scale-100 motion-reduce:animate-none"
            style={{
              width: f.s,
              height: f.s,
              rotate: `${f.rot}deg`,
              animationDelay: `${i * 0.7}s`,
            }}
          >
            <ProductIllustration name={f.n} label={f.n} className="size-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Expiry simulator: a sweet with feelings ---------- */
const STAGES = [
  {
    key: 'fresh',
    name: 'Fresh',
    min: 46,
    range: '46+ days',
    ring: '#2e7d4f',
    sat: 1,
    note: 'Feeling great. Sell as normal.',
  },
  {
    key: 'watch',
    name: 'Watch',
    min: 22,
    range: '45 to 22 days',
    ring: '#e8b931',
    sat: 0.85,
    note: 'A little nervous. Push it on the next route.',
  },
  {
    key: 'act',
    name: 'Act',
    min: 8,
    range: '21 to 8 days',
    ring: '#e07b39',
    sat: 0.6,
    note: 'Sweating! Discount it or move it now.',
  },
  {
    key: 'danger',
    name: 'Danger',
    min: 0,
    range: 'Under 7 days',
    ring: '#8b0010',
    sat: 0.35,
    note: 'Panic! Pull it from sale and plan the return.',
  },
] as const;
type Stage = (typeof STAGES)[number];
const stageOf = (days: number): Stage => STAGES.find((s) => days >= s.min) ?? STAGES[3];

const BROWS: Record<Stage['key'], [string, string] | null> = {
  fresh: null,
  watch: ['M66 82 Q80 77 92 83', 'M108 83 Q120 77 134 82'],
  act: ['M66 85 L92 75', 'M108 75 L134 85'],
  danger: ['M63 90 L92 69', 'M108 69 L137 90'],
};
const MOUTHS: Record<Stage['key'], { d: string; fill: string }> = {
  fresh: { d: 'M72 122 Q100 160 128 122 Z', fill: '#7a1d1d' },
  watch: { d: 'M78 130 Q100 142 122 130', fill: 'none' },
  act: { d: 'M76 134 Q88 126 100 134 T124 134', fill: 'none' },
  danger: { d: 'M74 148 Q100 112 126 148 Z', fill: '#5a0a0a' },
};

function SweetCharacter({ stage }: { stage: Stage }) {
  const k = stage.key;
  const brows = BROWS[k];
  const scared = k === 'danger';
  return (
    <svg
      viewBox="0 0 200 200"
      role="img"
      aria-label={`A sweet looking ${stage.name.toLowerCase()}`}
      className="size-full"
    >
      <circle
        cx="100"
        cy="104"
        r="92"
        fill={stage.ring}
        opacity="0.16"
        style={{ transition: 'fill 0.4s' }}
      />
      <ellipse cx="100" cy="176" rx="58" ry="9" fill="#231f20" opacity="0.12" />
      <g className={scared ? 'af-shake' : ''}>
        <g
          style={{
            filter: `saturate(${stage.sat}) brightness(${0.75 + stage.sat * 0.25})`,
            transition: 'filter 0.4s',
          }}
        >
          <rect
            x="38"
            y="48"
            width="124"
            height="118"
            rx="42"
            fill="#d98c2f"
            stroke="#8a4f12"
            strokeWidth="4"
          />
          <ellipse
            cx="72"
            cy="70"
            rx="22"
            ry="9"
            fill="#fff"
            opacity="0.35"
            transform="rotate(-20 72 70)"
          />
          {k === 'fresh' && (
            <>
              <circle cx="62" cy="122" r="8" fill="#e4002b" opacity="0.25" />
              <circle cx="138" cy="122" r="8" fill="#e4002b" opacity="0.25" />
            </>
          )}
        </g>
        <g className={k === 'fresh' ? 'af-blink' : ''}>
          <ellipse cx="80" cy="102" rx="12" ry={scared ? 15 : 13} fill="#fff" />
          <ellipse cx="120" cy="102" rx="12" ry={scared ? 15 : 13} fill="#fff" />
          <circle cx={k === 'act' ? 84 : 80} cy="104" r={scared ? 3 : 5.5} fill="#231f20" />
          <circle cx={k === 'act' ? 124 : 120} cy="104" r={scared ? 3 : 5.5} fill="#231f20" />
        </g>
        {brows &&
          brows.map((d) => (
            <path
              key={d}
              d={d}
              fill="none"
              stroke="#231f20"
              strokeWidth="4"
              strokeLinecap="round"
            />
          ))}
        <path
          d={MOUTHS[k].d}
          fill={MOUTHS[k].fill}
          stroke="#5a2d08"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ transition: 'd 0.3s' }}
        />
        {(k === 'act' || scared) && (
          <path className="af-drop" d="M152 64 Q161 78 152 86 Q143 78 152 64Z" fill="#7cc4ff" />
        )}
        {scared && (
          <path
            className="af-drop"
            style={{ animationDelay: '0.6s' }}
            d="M44 70 Q51 80 44 86 Q37 80 44 70Z"
            fill="#7cc4ff"
          />
        )}
        {scared && (
          <g>
            <circle cx="168" cy="38" r="16" fill="#8b0010" />
            <text x="168" y="46" textAnchor="middle" fontSize="24" fontWeight="700" fill="#fff">
              !
            </text>
          </g>
        )}
      </g>
      {k === 'fresh' && (
        <>
          <circle className="animate-pulse" cx="34" cy="48" r="4" fill="#f2a900" />
          <circle
            className="animate-pulse"
            cx="170"
            cy="86"
            r="3"
            fill="#f2a900"
            style={{ animationDelay: '0.5s' }}
          />
        </>
      )}
    </svg>
  );
}

export function ExpirySimulator() {
  const [days, setDays] = useState(60);
  const [playing, setPlaying] = useState(false);
  const stage = stageOf(days);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setDays((d) => {
        if (d <= 0) {
          setPlaying(false);
          return 0;
        }
        return d - 1;
      });
    }, 160);
    return () => clearInterval(id);
  }, [playing]);

  const toggle = () => {
    if (!playing && days <= 0) setDays(60);
    setPlaying((p) => !p);
  };

  return (
    <div className="mt-12 grid items-center gap-8 rounded-modal bg-white p-6 text-charcoal shadow-level-3 sm:p-8 lg:grid-cols-[320px_1fr]">
      <div className="mx-auto w-full max-w-[300px]">
        <div className="aspect-square">
          <SweetCharacter stage={stage} />
        </div>
      </div>
      <div>
        <p className="text-caption font-semibold tracking-widest text-stone uppercase">
          Days until expiry
        </p>
        <p className="flex items-baseline gap-3">
          <span className="text-[64px] leading-none font-bold tabular-nums">{days}</span>
          <span
            className="rounded-full px-3 py-1 text-body font-bold text-white"
            style={{ background: stage.ring, color: stage.key === 'watch' ? '#231f20' : '#fff' }}
          >
            {stage.name}
          </span>
        </p>
        <p className="mt-2 min-h-[3rem] text-h3 text-stone" aria-live="polite">
          {stage.note} <span className="text-body">({stage.range})</span>
        </p>

        <div className="mt-4">
          <input
            type="range"
            min={0}
            max={60}
            value={days}
            onChange={(e) => {
              setPlaying(false);
              setDays(Number(e.target.value));
            }}
            aria-label="Days until expiry"
            className="h-2 w-full cursor-pointer appearance-none rounded-full accent-charcoal"
            style={{
              background:
                'linear-gradient(to right,#8b0010 0 13%,#e07b39 13% 37%,#e8b931 37% 77%,#2e7d4f 77% 100%)',
            }}
          />
          <div className="mt-1 flex justify-between text-caption text-stone">
            <span>Expires today</span>
            <span>60 days</span>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggle}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-body font-semibold text-white transition-colors hover:bg-brand-deep"
          >
            {playing ? (
              <Pause aria-hidden className="size-4" />
            ) : (
              <Play aria-hidden className="size-4" />
            )}
            {playing ? 'Pause' : 'Watch it age'}
          </button>
          {(
            [
              ['Fresh batch', 55],
              ['Getting close', 30],
              ['Act now', 14],
              ['Last days', 4],
            ] as const
          ).map(([label, v]) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setPlaying(false);
                setDays(v);
              }}
              className="h-10 rounded-full border border-sand px-4 text-body font-medium transition-colors hover:border-charcoal hover:bg-cream"
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-5 text-body text-stone">
          In the real system, every batch is sorted like this automatically, and the oldest stock is
          always picked first.
        </p>
      </div>
    </div>
  );
}

/* ---------- Price simulator ---------- */
const rs = (n: number) =>
  `Rs ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function PriceSimulator() {
  const [wholesale, setWholesale] = useState(100);
  const [markup, setMarkup] = useState(1.1);
  const website = Math.round(wholesale * markup * 100) / 100;
  const extra = Math.max(0, Math.round((markup - 1) * 100));

  return (
    <div className="rounded-modal bg-linear-to-br from-gold/30 to-brand/10 p-6 sm:p-8">
      <div className="flex items-center gap-4">
        <div className="size-20 shrink-0 overflow-hidden rounded-full border-4 border-white shadow-level-2">
          <ProductIllustration name="Kalu Dodol" label="Kalu Dodol" className="size-full" />
        </div>
        <p className="text-h3 font-semibold">Try it: change the price and markup</p>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 text-center">
        <div className="rounded-card bg-white p-4 shadow-level-1">
          <p className="text-caption font-semibold text-stone">Shops pay</p>
          <p className="text-h1 font-bold tabular-nums">{rs(wholesale)}</p>
        </div>
        <div className="rounded-card bg-brand p-4 text-white shadow-level-2">
          <p className="text-caption font-semibold text-white/80">Website customers pay</p>
          <p className="text-h1 font-bold tabular-nums">{rs(website)}</p>
        </div>
      </div>

      <div className="mt-4 flex h-4 overflow-hidden rounded-full bg-white/70" aria-hidden="true">
        <div
          className="bg-charcoal transition-all duration-300"
          style={{ width: `${(wholesale / website) * 100}%` }}
        />
        <div
          className="bg-gold transition-all duration-300"
          style={{ width: `${100 - (wholesale / website) * 100}%` }}
        />
      </div>
      <p className="mt-1 text-center text-caption text-stone">
        {extra === 0 ? 'No markup' : `+${extra}% on top of the wholesale price`}
      </p>

      <div className="mt-5 space-y-4">
        <label className="block text-body font-semibold">
          Wholesale price: {rs(wholesale)}
          <input
            type="range"
            min={50}
            max={500}
            step={10}
            value={wholesale}
            onChange={(e) => setWholesale(Number(e.target.value))}
            className="mt-1 h-2 w-full cursor-pointer accent-charcoal"
          />
        </label>
        <label className="block text-body font-semibold">
          Markup: ×{markup.toFixed(2)}
          <input
            type="range"
            min={1}
            max={1.5}
            step={0.01}
            value={markup}
            onChange={(e) => setMarkup(Number(e.target.value))}
            className="mt-1 h-2 w-full cursor-pointer accent-brand"
          />
        </label>
      </div>
      <p className="mt-4 rounded-card bg-white/70 p-3 text-center text-body">
        The markup can never go below ×1.00, so online is never cheaper than a shop.
      </p>
    </div>
  );
}
