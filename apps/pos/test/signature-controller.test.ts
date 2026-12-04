import { describe, expect, it, vi } from 'vitest';
import {
  REFUSAL_REASON_REQUIRED,
  SignatureController,
  SIGNER_NAME_REQUIRED,
} from '../src/returns/signature-controller';

describe('SignatureController (C15)', () => {
  it('defaults to an empty signer name so one tap cannot confirm without typing who signed', () => {
    const controller = new SignatureController();
    expect(controller.getState().signerName).toBe('');
    expect(controller.validate()).toEqual({ ok: false, error: SIGNER_NAME_REQUIRED });

    controller.setSignerName('  Nimal Perera  ');
    expect(controller.validate()).toEqual({
      ok: true,
      outcome: { status: 'signed', signerName: 'Nimal Perera' },
    });
  });

  it('requires a non-empty signer name and clears the error once typed', () => {
    const controller = new SignatureController('');
    const listener = vi.fn();
    controller.subscribe(listener);

    expect(controller.validate()).toEqual({ ok: false, error: SIGNER_NAME_REQUIRED });
    expect(controller.getState().error).toBe(SIGNER_NAME_REQUIRED);

    controller.setSignerName('Kamal');
    expect(controller.getState().error).toBeNull();
    expect(controller.validate()).toEqual({
      ok: true,
      outcome: { status: 'signed', signerName: 'Kamal' },
    });
    expect(listener).toHaveBeenCalled();
  });

  it('switches to refusal mode, requires a refusal reason, and resets cleanly', () => {
    const controller = new SignatureController('Perera Stores');
    controller.setRefusedToSign(true);

    expect(controller.validate()).toEqual({ ok: false, error: REFUSAL_REASON_REQUIRED });

    controller.setRefusalReason('  Owner away; helper declined to sign  ');
    expect(controller.getState().error).toBeNull();
    expect(controller.validate()).toEqual({
      ok: true,
      outcome: { status: 'refused', refusalReason: 'Owner away; helper declined to sign' },
    });

    controller.reset('New Shop');
    expect(controller.getState()).toEqual({
      signerName: 'New Shop',
      refusedToSign: false,
      refusalReason: '',
      error: null,
    });
  });
});
