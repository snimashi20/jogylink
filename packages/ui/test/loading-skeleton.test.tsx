import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoadingSkeleton, Skeleton, type SkeletonShape } from '../src';

describe('Skeleton (C24)', () => {
  it.each<SkeletonShape>(['text', 'title', 'block', 'circle'])(
    'draws the %s shape and hides it from assistive technology',
    (shape) => {
      const { container } = render(<Skeleton shape={shape} />);
      const el = container.firstElementChild;
      expect(el).toHaveAttribute('aria-hidden', 'true');
      expect(el?.className).toContain('animate-pulse');
    },
  );

  it('stops pulsing under prefers-reduced-motion', () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild?.className).toContain('motion-reduce:animate-none');
  });

  it('draws one row per line, shortening the last so it reads as prose', () => {
    const { container } = render(<Skeleton shape="text" lines={3} />);
    const rows = container.firstElementChild!.children;
    expect(rows).toHaveLength(3);
    expect(rows[0]?.className).toContain('w-full');
    expect(rows[1]?.className).toContain('w-full');
    expect(rows[2]?.className).toContain('w-2/3');
  });

  it('does not multiply rows for shapes that are not text', () => {
    const { container } = render(<Skeleton shape="block" lines={4} />);
    expect(container.querySelectorAll('div')).toHaveLength(1);
  });
});

describe('LoadingSkeleton (C24)', () => {
  it('announces what is loading once, politely, however many shapes it holds', () => {
    render(
      <LoadingSkeleton label="Loading sales">
        <Skeleton shape="title" />
        <Skeleton shape="text" lines={3} />
      </LoadingSkeleton>,
    );

    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-busy', 'true');
    // One announcement, not one per shape.
    expect(screen.getAllByText('Loading sales')).toHaveLength(1);
  });

  it('keeps the label out of the visible layout', () => {
    render(
      <LoadingSkeleton label="Loading your cart">
        <Skeleton />
      </LoadingSkeleton>,
    );
    expect(screen.getByText('Loading your cart').className).toContain('sr-only');
  });
});
