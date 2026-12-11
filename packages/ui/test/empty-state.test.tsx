import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PackageOpen } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { Button, EmptyState } from '../src';

describe('EmptyState (C12)', () => {
  it('renders an accessible status region with the title and description', () => {
    render(
      <EmptyState
        title="No returns recorded yet"
        description="Returns captured by the worker in the van will appear here once synced."
      />,
    );

    const status = screen.getByRole('status');
    expect(status).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'No returns recorded yet' }),
    ).toBeVisible();
    expect(
      screen.getByText('Returns captured by the worker in the van will appear here once synced.'),
    ).toBeVisible();
  });

  it('hides the decorative default icon from assistive technologies and omits it when icon={null}', () => {
    const { container, rerender } = render(<EmptyState title="No claims awaiting action" />);
    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(container.querySelector('[aria-hidden="true"]')).toBeInTheDocument();

    rerender(<EmptyState title="No claims awaiting action" icon={null} />);
    expect(container.querySelector('svg')).not.toBeInTheDocument();
  });

  it('supports a custom icon, headingLevel="h3", and compact mode', () => {
    render(
      <EmptyState
        title="Nothing in quarantine"
        icon={<PackageOpen data-testid="custom-icon" />}
        headingLevel="h3"
        compact
      />,
    );

    expect(screen.getByTestId('custom-icon')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Nothing in quarantine' })).toBeVisible();
  });

  it('renders and triggers an optional action', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();

    render(
      <EmptyState
        title="No matching returns"
        description="Try widening the date range or clearing your filters."
        action={
          <Button variant="secondary" onClick={onClear}>
            Clear filters
          </Button>
        }
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
