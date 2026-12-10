'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles } from 'lucide-react';

/**
 * Floating "Explore admin features" pill in the top-right corner of the sign-in page.
 * Drawn into document.body so no animated or transformed parent can move it.
 */
export function AdminFeaturesCorner() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <Link
      href="/admin-features"
      className="fixed top-4 right-4 z-50 inline-flex h-11 items-center gap-2 rounded-full border border-white/30 bg-charcoal/90 px-5 text-body font-semibold text-white shadow-level-3 backdrop-blur transition-all hover:-translate-y-0.5 hover:bg-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
    >
      <Sparkles aria-hidden className="size-4 text-gold" />
      Explore admin features
    </Link>,
    document.body,
  );
}
