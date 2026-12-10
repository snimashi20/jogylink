import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineBanner } from '../src';

/** Drives `navigator.onLine` the way the browser does: set the value, then fire the event. */
function setNetwork(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { value: online, configurable: true });
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  setNetwork(true);
});

afterEach(() => {
  vi.useRealTimers();
  setNetwork(true);
});

describe('OfflineBanner (C13)', () => {
  it('says nothing on a first render while online', () => {
    render(<OfflineBanner />);
    expect(screen.queryByText(/offline/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Back online/)).not.toBeInTheDocument();
  });

  it('keeps the live region mounted even while empty, so the warning is announced', () => {
    render(<OfflineBanner />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
  });

  it('warns that changes may not be saved when the network drops', () => {
    render(<OfflineBanner />);
    setNetwork(false);
    expect(screen.getByText(/You are offline/)).toBeVisible();
    expect(screen.getByText(/may not be saved/)).toBeVisible();
  });

  it('confirms recovery, then clears itself', () => {
    render(<OfflineBanner reconnectedNoticeMs={4000} />);
    setNetwork(false);
    setNetwork(true);

    expect(screen.getByText('Back online.')).toBeVisible();
    act(() => void vi.advanceTimersByTime(4000));
    expect(screen.queryByText('Back online.')).not.toBeInTheDocument();
  });

  it('can skip the recovery notice', () => {
    render(<OfflineBanner reconnectedNoticeMs={0} />);
    setNetwork(false);
    setNetwork(true);
    expect(screen.queryByText('Back online.')).not.toBeInTheDocument();
  });

  it('takes a forced state, for a page that tracks the network itself', () => {
    const { rerender } = render(<OfflineBanner online={false} />);
    expect(screen.getByText(/You are offline/)).toBeVisible();

    rerender(<OfflineBanner online={true} />);
    expect(screen.getByText('Back online.')).toBeVisible();
  });

  it('accepts wording a page needs instead of the default', () => {
    render(<OfflineBanner online={false} message="No signal. Bills are saved on this device." />);
    expect(screen.getByText('No signal. Bills are saved on this device.')).toBeVisible();
    expect(screen.queryByText(/may not be saved/)).not.toBeInTheDocument();
  });
});
