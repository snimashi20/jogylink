/**
 * Plain-TypeScript state and validation rules for the POS Signature Reminder (C15).
 *
 * Shared shape compatible with both M5 (after printing the single-copy sale receipt) and M7
 * (confirming a shop's return credit slip). Tested directly in Node via Vitest.
 */

export type SignatureOutcome =
  { status: 'signed'; signerName: string } | { status: 'refused'; refusalReason: string };

export interface SignatureDraftState {
  signerName: string;
  refusedToSign: boolean;
  refusalReason: string;
  error: string | null;
}

export type SignatureValidationResult =
  { ok: true; outcome: SignatureOutcome } | { ok: false; error: string };

export const SIGNER_NAME_REQUIRED = 'Enter the name of the shop owner or person signing the slip.';
export const REFUSAL_REASON_REQUIRED = 'Enter the reason why the shop refused to sign.';

export class SignatureController {
  private state: SignatureDraftState;
  private listeners = new Set<() => void>();

  constructor(defaultSignerName = '') {
    this.state = {
      signerName: defaultSignerName,
      refusedToSign: false,
      refusalReason: '',
      error: null,
    };
  }

  getState = (): SignatureDraftState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: SignatureDraftState): void {
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }

  setSignerName(signerName: string): void {
    this.set({
      ...this.state,
      signerName,
      error: !this.state.refusedToSign && signerName.trim() ? null : this.state.error,
    });
  }

  setRefusedToSign(refusedToSign: boolean): void {
    this.set({
      ...this.state,
      refusedToSign,
      error: null,
    });
  }

  setRefusalReason(refusalReason: string): void {
    this.set({
      ...this.state,
      refusalReason,
      error: this.state.refusedToSign && refusalReason.trim() ? null : this.state.error,
    });
  }

  reset(defaultSignerName = ''): void {
    this.set({
      signerName: defaultSignerName,
      refusedToSign: false,
      refusalReason: '',
      error: null,
    });
  }

  validate(): SignatureValidationResult {
    if (this.state.refusedToSign) {
      const reason = this.state.refusalReason.trim();
      if (!reason) {
        this.set({ ...this.state, error: REFUSAL_REASON_REQUIRED });
        return { ok: false, error: REFUSAL_REASON_REQUIRED };
      }
      this.set({ ...this.state, error: null });
      return { ok: true, outcome: { status: 'refused', refusalReason: reason } };
    }

    const name = this.state.signerName.trim();
    if (!name) {
      this.set({ ...this.state, error: SIGNER_NAME_REQUIRED });
      return { ok: false, error: SIGNER_NAME_REQUIRED };
    }
    this.set({ ...this.state, error: null });
    return { ok: true, outcome: { status: 'signed', signerName: name } };
  }
}
