import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  formatCapturedTimestamp,
  isSha256Hex,
  PhotoCaptureController,
  sha256Hex,
  type PhotoCaptureAdapter,
} from '../src/returns/photo-controller';

describe('sha256Hex (binary integrity digest)', () => {
  it('matches Node crypto SHA-256 across empty, short, multi-block, and binary payloads', () => {
    const samples: Uint8Array[] = [
      new Uint8Array(0),
      new TextEncoder().encode('abc'),
      new TextEncoder().encode(
        'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq-longer-than-64-bytes-block!',
      ),
      // Simulated compressed JPEG header + arbitrary binary bytes
      new Uint8Array([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9,
      ]),
    ];

    for (const sample of samples) {
      const expected = createHash('sha256').update(sample).digest('hex');
      const actual = sha256Hex(sample);
      expect(actual).toBe(expected);
      expect(isSha256Hex(actual)).toBe(true);
    }
  });
});

describe('PhotoCaptureController (C14)', () => {
  const sampleBytes = new Uint8Array([0xff, 0xd8, 0x01, 0x02, 0x03, 0xff, 0xd9]);
  const fixedDate = new Date('2026-12-04T09:15:00.000Z');

  it('starts idle, captures compressed bytes, and stores the exact binary SHA-256', async () => {
    const adapter: PhotoCaptureAdapter = {
      captureAndCompress: vi.fn(async () => ({
        uri: 'file:///cache/return-001.jpg',
        bytes: sampleBytes,
      })),
    };
    const controller = new PhotoCaptureController({ adapter, now: () => fixedDate });
    const listener = vi.fn();
    controller.subscribe(listener);

    expect(controller.getState()).toEqual({ status: 'idle', error: null });

    const captured = await controller.capture();
    expect(listener).toHaveBeenCalled();
    expect(captured).toEqual({
      uri: 'file:///cache/return-001.jpg',
      sha256: createHash('sha256').update(sampleBytes).digest('hex'),
      byteLength: sampleBytes.byteLength,
      capturedAt: fixedDate,
    });
    expect(controller.getState()).toEqual({ status: 'ready', photo: captured, error: null });
  });

  it('keeps the previous photo without an error when the worker cancels a retake', async () => {
    let call = 0;
    const adapter: PhotoCaptureAdapter = {
      captureAndCompress: vi.fn(async () => {
        call += 1;
        return call === 1 ? { uri: 'file:///cache/first.jpg', bytes: sampleBytes } : null;
      }),
    };
    const controller = new PhotoCaptureController({ adapter, now: () => fixedDate });

    const first = await controller.capture();
    const afterCancel = await controller.capture();

    expect(afterCancel).toEqual(first);
    expect(controller.getState()).toEqual({ status: 'ready', photo: first, error: null });
  });

  it('rejects empty byte payloads and preserves clear error messages on camera failure', async () => {
    const emptyAdapter: PhotoCaptureAdapter = {
      captureAndCompress: async () => ({
        uri: 'file:///cache/empty.jpg',
        bytes: new Uint8Array(0),
      }),
    };
    const emptyController = new PhotoCaptureController({ adapter: emptyAdapter });
    expect(await emptyController.capture()).toBeNull();
    expect(emptyController.getState()).toEqual({
      status: 'idle',
      error: 'Captured photo file is empty. Try taking the photo again.',
    });

    const brokenAdapter: PhotoCaptureAdapter = {
      captureAndCompress: async () => {
        throw new Error('Camera permission was denied.');
      },
    };
    const brokenController = new PhotoCaptureController({ adapter: brokenAdapter });
    expect(await brokenController.capture()).toBeNull();
    expect(brokenController.getState()).toEqual({
      status: 'idle',
      error: 'Camera permission was denied.',
    });
  });

  it('clears captured evidence, syncs external null resets, and formats local timestamps cleanly', async () => {
    const adapter: PhotoCaptureAdapter = {
      captureAndCompress: async () => ({ uri: 'file:///cache/one.jpg', bytes: sampleBytes }),
    };
    const controller = new PhotoCaptureController({ adapter, now: () => fixedDate });
    const captured = await controller.capture();
    expect(controller.getState().status).toBe('ready');

    // Parent clears controlled `value` to null (after save or product switch)
    controller.syncExternalValue(null);
    expect(controller.getState()).toEqual({ status: 'idle', error: null });

    // Parent restores a controlled photo value
    controller.syncExternalValue(captured);
    expect(controller.getState()).toEqual({ status: 'ready', photo: captured, error: null });

    controller.clear();
    expect(controller.getState()).toEqual({ status: 'idle', error: null });
    expect(formatCapturedTimestamp(new Date(2026, 11, 4, 14, 5))).toBe('2026-12-04 14:05');
  });
});
