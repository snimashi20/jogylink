'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Fades its content in as it scrolls into view.
 *
 * Content is VISIBLE by default (server render, no JavaScript, tests): it is only hidden on the
 * client, only when it starts below the fold, and never when the visitor asks for reduced
 * motion. So nothing can get stuck invisible.
 */
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return; // already on screen

    setHidden(true);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setHidden(false);
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={[
        'transition duration-700 ease-out motion-reduce:transition-none',
        hidden ? 'translate-y-6 opacity-0' : 'translate-y-0 opacity-100',
        className ?? '',
      ].join(' ')}
    >
      {children}
    </div>
  );
}
