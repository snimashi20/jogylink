import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';

/** Button on the sign-in page that opens the public "Admin features" tour. */
export function AdminFeaturesLink() {
  return (
    <Link
      href="/admin-features"
      className="group mt-5 flex items-center justify-between gap-3 overflow-hidden rounded-card border border-brand/30 bg-linear-to-r from-brand/10 via-gold/25 to-brand/10 px-4 py-3 text-body font-semibold text-charcoal transition-all hover:-translate-y-0.5 hover:border-brand hover:shadow-level-2 focus-visible:outline-2 focus-visible:outline-brand"
    >
      <span className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-full bg-brand text-white"
        >
          <Sparkles className="size-4" />
        </span>
        Explore admin features
      </span>
      <ArrowRight
        aria-hidden
        className="size-5 text-brand transition-transform group-hover:translate-x-1"
      />
    </Link>
  );
}
