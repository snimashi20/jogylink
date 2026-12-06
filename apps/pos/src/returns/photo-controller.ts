/**
 * Plain-TypeScript photo capture and integrity hashing rules for the POS (C14).
 *
 * Kept free of React and native camera imports so Vitest can verify the full state machine and
 * binary hashing rules in Node (`apps/pos/vitest.config.mts`).
 *
 * Integrity rule:
 *  1. The camera adapter MUST compress/resize the image first and return the exact final upload
 *     bytes (`Uint8Array`).
 *  2. We compute a lowercase hex SHA-256 over those raw binary bytes at capture time.
 *  3. When the server later downloads the uploaded image from Cloudinary, hashing its raw bytes
 *     with `crypto.createHash('sha256')` yields the exact same digest.
 */

export interface RawCapturedImage {
  uri: string;
  /** Exact compressed file bytes that will later be uploaded to Cloudinary. */
  bytes: Uint8Array;
  capturedAt?: Date;
}

export interface PhotoCaptureAdapter {
  /** Opens the camera, compresses the result, and returns `null` when the worker cancels. */
  captureAndCompress(): Promise<RawCapturedImage | null>;
}

export interface CapturedPhotoEvidence {
  uri: string;
  /** 64-character lowercase hex SHA-256 of the compressed binary bytes. */
  sha256: string;
  byteLength: number;
  /** Device clock time when the photo was taken (stored alongside server receivedAt). */
  capturedAt: Date;
}

export type PhotoCaptureState =
  | { status: 'idle'; error: string | null }
  | { status: 'capturing'; previous: CapturedPhotoEvidence | null }
  | { status: 'ready'; photo: CapturedPhotoEvidence; error: string | null };

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

/**
 * Pure RFC 6234 SHA-256 over raw binary bytes (`Uint8Array`), returning 64 lowercase hex chars.
 * Runs identically in React Native (Hermes) and Node with zero native binary dependencies.
 */
export function sha256Hex(bytes: Uint8Array): string {
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLenHi = Math.floor(bytes.byteLength / 0x20000000);
  const bitLenLo = (bytes.byteLength << 3) >>> 0;
  const paddedLength = Math.ceil((bytes.byteLength + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.byteLength] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, bitLenHi, false);
  view.setUint32(paddedLength - 4, bitLenLo, false);

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15]!;
      const w2 = w[i - 2]!;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

export function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

export function formatCapturedTimestamp(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export interface PhotoCaptureControllerOptions {
  adapter: PhotoCaptureAdapter;
  now?: () => Date;
  initialPhoto?: CapturedPhotoEvidence | null;
}

export class PhotoCaptureController {
  private state: PhotoCaptureState;
  private listeners = new Set<() => void>();

  constructor(private readonly options: PhotoCaptureControllerOptions) {
    this.state = options.initialPhoto
      ? { status: 'ready', photo: options.initialPhoto, error: null }
      : { status: 'idle', error: null };
  }

  getState = (): PhotoCaptureState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: PhotoCaptureState): void {
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }

  /** Captures a photo (or retakes one), compresses it via the adapter, and hashes its bytes. */
  async capture(): Promise<CapturedPhotoEvidence | null> {
    if (this.state.status === 'capturing') return null;

    const previous = this.state.status === 'ready' ? this.state.photo : null;
    this.set({ status: 'capturing', previous });

    try {
      const result = await this.options.adapter.captureAndCompress();
      if (!result) {
        // Cancelled camera: restore any previous photo cleanly without showing an error.
        this.set(
          previous
            ? { status: 'ready', photo: previous, error: null }
            : { status: 'idle', error: null },
        );
        return previous;
      }

      const uri = result.uri.trim();
      if (!uri) {
        return this.fail(
          previous,
          'Camera did not return a file path. Try taking the photo again.',
        );
      }
      if (result.bytes.byteLength === 0) {
        return this.fail(previous, 'Captured photo file is empty. Try taking the photo again.');
      }

      const photo: CapturedPhotoEvidence = {
        uri,
        sha256: sha256Hex(result.bytes),
        byteLength: result.bytes.byteLength,
        capturedAt: result.capturedAt ?? (this.options.now ? this.options.now() : new Date()),
      };
      this.set({ status: 'ready', photo, error: null });
      return photo;
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Could not take the photo. Check camera permission and try again.';
      return this.fail(previous, message);
    }
  }

  clear(): void {
    if (this.state.status === 'capturing') return;
    this.set({ status: 'idle', error: null });
  }

  /**
   * Synchronises the controller with a controlled `value` prop from the parent form (for example,
   * clearing the displayed photo after a return is saved or when the worker picks another product).
   */
  syncExternalValue(photo: CapturedPhotoEvidence | null): void {
    if (this.state.status === 'capturing') return;
    if (photo === null) {
      if (this.state.status === 'ready') {
        this.set({ status: 'idle', error: null });
      }
      return;
    }
    if (
      this.state.status !== 'ready' ||
      this.state.photo.uri !== photo.uri ||
      this.state.photo.sha256 !== photo.sha256
    ) {
      this.set({ status: 'ready', photo, error: null });
    }
  }

  private fail(previous: CapturedPhotoEvidence | null, error: string): null {
    this.set(previous ? { status: 'ready', photo: previous, error } : { status: 'idle', error });
    return null;
  }
}
