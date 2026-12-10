import { Boxes, Receipt, Truck } from 'lucide-react';
import styles from './login.module.css';

/**
 * The left side of the sign-in page: Jogy red, drifting sweets and three one-line promises.
 * The sweets are original drawings, decoration only (aria-hidden), so no information is lost
 * when they are not seen. Colours come from the brand tokens.
 */

function WrappedCandy({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 120 70"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <path d="M22 35 6 18v34zM98 35l16-17v34z" fill="#f2a900" />
      <ellipse cx="60" cy="35" rx="38" ry="24" fill="#fff6e6" />
      <path
        d="M30 24c10-8 50-8 60 0"
        stroke="#e4002b"
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M30 46c10 8 50 8 60 0"
        stroke="#e4002b"
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M48 20c-6 10-6 20 0 30M72 20c6 10 6 20 0 30"
        stroke="#f2a900"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Laddu({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 80 80"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <circle cx="40" cy="40" r="34" fill="#f2a900" />
      <circle cx="30" cy="28" r="14" fill="#ffd25a" opacity=".55" />
      {[
        [24, 40],
        [38, 24],
        [52, 36],
        [34, 54],
        [54, 54],
        [20, 56],
        [46, 44],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="2.6" fill="#b97800" opacity=".7" />
      ))}
    </svg>
  );
}

function Swirl({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <circle cx="50" cy="50" r="44" fill="#fff6e6" />
      <path
        d="M50 50m0 0c0-6 8-8 12-4s2 14-6 16-18-4-18-16 12-22 26-20 26 16 22 30-20 24-36 22"
        fill="none"
        stroke="#e4002b"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Star({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 60 60"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <path d="m30 4 7 17 18 2-14 12 4 18-15-10-15 10 4-18L5 23l18-2z" fill="#ffd25a" />
    </svg>
  );
}

const PROMISES = [
  { icon: Boxes, text: 'Every batch, every expiry date, in one place' },
  { icon: Receipt, text: 'Credit and receipts that always add up' },
  { icon: Truck, text: 'Vans loaded right, routes run smoothly' },
] as const;

export function LoginScene() {
  return (
    <section
      className={`${styles.panel} relative hidden flex-1 overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-14`}
    >
      <div className={`${styles.grain} absolute inset-0`} aria-hidden="true" />

      {/* big slow ring behind everything */}
      <svg
        viewBox="0 0 400 400"
        aria-hidden="true"
        focusable="false"
        className={`${styles.spin} absolute -right-40 -bottom-40 h-[34rem] w-[34rem] opacity-[0.12]`}
      >
        <g fill="none" stroke="#fff" strokeWidth="2">
          {[190, 150, 110, 70].map((r) => (
            <circle key={r} cx="200" cy="200" r={r} strokeDasharray="4 12" />
          ))}
        </g>
      </svg>

      <WrappedCandy
        className={`${styles.float} absolute top-[14%] right-[12%] w-36 drop-shadow-xl`}
        style={{ ['--r' as string]: '-12deg' }}
      />
      <Laddu className={`${styles.floatSlow} absolute top-[46%] right-[28%] w-24 drop-shadow-xl`} />
      <Swirl
        className={`${styles.float} absolute right-[8%] bottom-[18%] w-28 drop-shadow-xl`}
        style={{ ['--r' as string]: '10deg' }}
      />
      <Star className={`${styles.floatSlow} absolute top-[30%] right-[44%] w-9 opacity-90`} />
      <Star className={`${styles.float} absolute right-[40%] bottom-[10%] w-6 opacity-70`} />

      <div className={`${styles.rise} relative flex items-center gap-3`}>
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-xl font-extrabold text-brand shadow-lg">
          J
        </span>
        <span className="text-h2 font-extrabold tracking-wide uppercase">JogyLink</span>
      </div>

      <div className={`${styles.riseLate} relative max-w-lg`}>
        <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-caption font-semibold tracking-wide text-white uppercase ring-1 ring-white/25">
          <span className="h-2 w-2 rounded-full bg-gold" aria-hidden="true" />
          Jogy Products · Hikkaduwa
        </p>
        <h2 className="text-[44px] leading-[1.08] font-extrabold tracking-tight">
          Every sweet,
          <br />
          <span className="text-gold">accounted for.</span>
        </h2>
        <p className="mt-5 max-w-md text-h3 leading-relaxed text-white/85">
          Stock, credit and orders from the van to the shop, together in one calm place.
        </p>
        <ul className="mt-9 space-y-3.5">
          {PROMISES.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 text-body font-medium text-white/95">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/15 ring-1 ring-white/25">
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </div>

      <p className="relative text-caption text-white/70">© Jogy Products · JogyLink</p>
    </section>
  );
}
