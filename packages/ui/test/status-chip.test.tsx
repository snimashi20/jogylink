import { render, screen } from '@testing-library/react';
import { Truck } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { StatusChip, type StatusChipTone } from '../src';

describe('StatusChip (C2)', () => {
  it.each<[StatusChipTone, string]>([
    ['safe', 'Safe'],
    ['watch', 'Watch'],
    ['act', 'Act now'],
    ['alarm', 'Blocked'],
    ['info', 'Courier'],
    ['neutral', 'Inactive'],
  ])('renders both a decorative icon and readable text for %s tone', (tone, label) => {
    const { container } = render(<StatusChip tone={tone} label={label} />);
    expect(screen.getByText(label)).toBeVisible();
    const iconWrap = container.querySelector('[aria-hidden="true"]');
    expect(iconWrap).toBeInTheDocument();
    expect(iconWrap?.querySelector('svg')).toBeInTheDocument();
  });

  it('uses dark charcoal text on watch amber for contrast compliance', () => {
    const { container } = render(<StatusChip tone="watch" label="Watch" />);
    expect(container.firstElementChild?.className).toContain('text-charcoal');
  });

  it('supports a custom icon and icon={null}', () => {
    const { container, rerender } = render(
      <StatusChip tone="info" label="Doorstep" icon={<Truck data-testid="truck-icon" />} />,
    );
    expect(screen.getByTestId('truck-icon')).toBeInTheDocument();

    rerender(<StatusChip tone="neutral" label="Plain" icon={null} />);
    expect(container.querySelector('svg')).not.toBeInTheDocument();
  });
});
