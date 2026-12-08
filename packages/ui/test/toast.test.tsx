import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ToastHost, toast } from '../src';

/*
 * sonner makes its toasts swipeable through the Pointer Capture API, which jsdom does not
 * implement. Without these the swipe handler throws on the first pointer event and the whole
 * file fails with an unhandled error, having nothing to do with what is being tested.
 */
beforeAll(() => {
  const el = globalThis.Element.prototype as unknown as Record<string, unknown>;
  el.setPointerCapture ??= () => {};
  el.releasePointerCapture ??= () => {};
  el.hasPointerCapture ??= () => false;
});

afterEach(() => toast.dismiss());

describe('toast (C11)', () => {
  it('shows the title and its supporting line', async () => {
    render(<ToastHost />);
    toast.success('Payment recorded', { description: 'Rs 1,350.00 against INV-0042.' });

    expect(await screen.findByText('Payment recorded')).toBeVisible();
    expect(screen.getByText('Rs 1,350.00 against INV-0042.')).toBeVisible();
  });

  it('never expires an error, while the other tones clear themselves', async () => {
    /*
     * The clock must be fake BEFORE the toasts are raised: sonner schedules each timeout as the
     * toast appears, and a timer created against the real clock is not advanced by a fake one.
     */
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<ToastHost />);
      toast.success('Shop saved');
      toast.error('Could not save the shop');
      await screen.findByText('Shop saved');
      await screen.findByText('Could not save the shop');

      // Past every finite tone: success is 4s, and warning, the longest, is 8s.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });

      await waitFor(() => expect(screen.queryByText('Shop saved')).not.toBeInTheDocument());
      // The error has no expiry at all. If it ever gains one, this fails.
      expect(screen.getByText('Could not save the shop')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs the action and offers it by its label', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<ToastHost />);
    toast.success('Claim resolved', { action: { label: 'Undo', onClick } });

    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('dismisses on request', async () => {
    render(<ToastHost />);
    const id = toast.info('Syncing');
    await screen.findByText('Syncing');

    toast.dismiss(id);
    await waitFor(() => expect(screen.queryByText('Syncing')).not.toBeInTheDocument());
  });

  it('drops the call rather than throwing when no host is mounted', () => {
    expect(() => toast.success('Nobody is listening')).not.toThrow();
  });
});
