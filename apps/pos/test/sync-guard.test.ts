import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardSignOut, setUnsentCountReader } from '../src/sync/guard';

afterEach(() => setUnsentCountReader(null));

describe('guardSignOut', () => {
  it('allows signing out when everything has been sent', async () => {
    setUnsentCountReader(async () => 0);
    expect(await guardSignOut()).toBeNull();
  });

  it('blocks signing out while a sale is still on the phone, and says where to look', async () => {
    setUnsentCountReader(async () => 1);
    const message = await guardSignOut();
    expect(message).toMatch(/1 sale has not reached the office/);
    expect(message).toMatch(/Sync status/);
  });

  it('counts more than one without saying "1 items"', async () => {
    setUnsentCountReader(async () => 4);
    expect(await guardSignOut()).toMatch(/^4 items have not reached the office/);
  });

  it('allows signing out when there is no device store to ask', async () => {
    // The app runs before the database is open, and on a phone where it cannot be opened at all.
    expect(await guardSignOut()).toBeNull();
  });

  it('allows signing out when the count cannot be read, rather than stranding the worker', async () => {
    setUnsentCountReader(() => Promise.reject(new Error('database is locked')));
    expect(await guardSignOut()).toBeNull();
  });

  it('asks again every time, so a sale made after the last check still blocks', async () => {
    const reader = vi.fn<() => Promise<number>>().mockResolvedValueOnce(0).mockResolvedValueOnce(2);
    setUnsentCountReader(reader);

    expect(await guardSignOut()).toBeNull();
    expect(await guardSignOut()).toMatch(/2 items/);
    expect(reader).toHaveBeenCalledTimes(2);
  });
});
