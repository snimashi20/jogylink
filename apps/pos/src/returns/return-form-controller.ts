import {
  calculateReturnCreditCents,
  fromCents,
  RETURN_REASONS,
  type Cents,
  type ReturnReason,
  type UnitType,
} from '@jogylink/shared';
import type { CapturedPhotoEvidence } from './photo-controller';
import type { SignatureOutcome } from './signature-controller';

/** Product option cached on the POS device (wholesale price only, never retail). */
export interface PosReturnProductOption {
  id: string;
  sku: string;
  name: string;
  unitType: UnitType;
  /** Per pack for `piece` products; per 1 kg (1,000 g) for `weight` products. */
  wholesalePriceCents: Cents;
  /** Known pack size when M1 stores it on `product`; never guessed when absent. */
  defaultUnitsPerPack?: number | null;
  /** Optional unit price from a linked prior bill line (`saleUuid` + `saleLineNo`). */
  saleUnitPriceCents?: Cents | null;
  saleUuid?: string | null;
  saleLineNo?: number | null;
  batchId?: string | null;
  batchCode?: string | null;
}

/**
 * Shape passed to M6's `PosRepository.saveReturn(...)` (aligned with ReturnInput v2).
 * M7 screens never import `expo-sqlite` directly.
 */
export interface PosReturnSubmission {
  uuid: string;
  shopId: string;
  productId: string;
  batchId: string | null;
  saleUuid: string | null;
  saleLineNo: number | null;
  returnUnit: UnitType;
  quantityReturned: number;
  unitsPerPack: number | null;
  isPartial: boolean;
  creditCents: Cents;
  reason: ReturnReason;
  note: string | null;
  photoPath: string;
  photoSha256: string;
  signatureReceived: boolean;
  signerName: string | null;
  signatureRefusedReason: string | null;
  returnedAt: Date;
}

export interface PosReturnRepositoryPort {
  saveReturn(ret: PosReturnSubmission): Promise<void>;
}

export function formatPosRupees(cents: Cents): string {
  return `Rs ${fromCents(cents).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export type ReturnMode = 'whole' | 'partial';

export interface ReturnFormState {
  mode: ReturnMode;
  selectedProductId: string | null;
  quantityReturned: number;
  /** Null until entered by the worker (or supplied by `product.defaultUnitsPerPack`). Never guessed. */
  unitsPerPack: number | null;
  reason: ReturnReason;
  note: string;
  photo: CapturedPhotoEvidence | null;
  saving: boolean;
  savedCount: number;
  error: string | null;
  lastSaved: {
    uuid: string;
    productName: string;
    creditCents: Cents;
  } | null;
}

export interface ReturnFormControllerOptions {
  mode: ReturnMode;
  shopId: string;
  products: readonly PosReturnProductOption[];
  repository: PosReturnRepositoryPort;
  generateUuid: () => string;
}

export class ReturnFormController {
  private state: ReturnFormState;
  private listeners = new Set<() => void>();
  /** Kept when a save fails after the return is already on the phone, so a retry is the same return. */
  private pendingUuid: string | null = null;

  constructor(private readonly options: ReturnFormControllerOptions) {
    const first = options.products[0] ?? null;
    this.state = {
      mode: options.mode,
      selectedProductId: first?.id ?? null,
      quantityReturned: first?.unitType === 'weight' ? 250 : 1,
      unitsPerPack:
        options.mode === 'partial' && first?.unitType === 'piece'
          ? (first.defaultUnitsPerPack ?? null)
          : null,
      reason: 'expired',
      note: '',
      photo: null,
      saving: false,
      savedCount: 0,
      error: null,
      lastSaved: null,
    };
  }

  getState = (): ReturnFormState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: ReturnFormState): void {
    this.state = next;
    this.listeners.forEach((l) => l());
  }

  getSelectedProduct(): PosReturnProductOption | null {
    if (!this.state.selectedProductId) return null;
    return this.options.products.find((p) => p.id === this.state.selectedProductId) ?? null;
  }

  selectProduct(productId: string): void {
    const product = this.options.products.find((p) => p.id === productId);
    if (!product) return;

    // Switching products MUST clear `photo` so evidence from item A is never saved against item B.
    this.set({
      ...this.state,
      selectedProductId: product.id,
      quantityReturned: product.unitType === 'weight' ? 250 : 1,
      unitsPerPack:
        this.state.mode === 'partial' && product.unitType === 'piece'
          ? (product.defaultUnitsPerPack ?? null)
          : null,
      photo: null,
      error: null,
      lastSaved: null,
    });
  }

  setQuantityReturned(quantityReturned: number): void {
    this.set({ ...this.state, quantityReturned, error: null });
  }

  setUnitsPerPack(unitsPerPack: number | null): void {
    this.set({ ...this.state, unitsPerPack, error: null });
  }

  setReason(reason: ReturnReason): void {
    if (!(RETURN_REASONS as readonly string[]).includes(reason)) return;
    this.set({ ...this.state, reason, error: null });
  }

  setNote(note: string): void {
    this.set({ ...this.state, note, error: null });
  }

  setPhoto(photo: CapturedPhotoEvidence | null): void {
    this.set({ ...this.state, photo, error: null });
  }

  /** Computes the live pro-rata credit preview, or returns an explanation when inputs are invalid. */
  previewCredit(): { ok: true; creditCents: Cents } | { ok: false; reason: string } {
    const product = this.getSelectedProduct();
    if (!product) return { ok: false, reason: 'Select a product first.' };

    const isPartial = this.state.mode === 'partial' || product.unitType === 'weight';

    if (this.state.mode === 'whole' && product.unitType === 'weight') {
      return {
        ok: false,
        reason: 'Weight products are returned in grams on the Partial / Loose Return screen.',
      };
    }

    if (product.unitType === 'piece' && isPartial && this.state.unitsPerPack == null) {
      return {
        ok: false,
        reason: 'Enter the total number of pieces in one full pack.',
      };
    }

    try {
      const creditCents = calculateReturnCreditCents({
        returnUnit: product.unitType,
        quantityReturned: this.state.quantityReturned,
        isPartial: product.unitType === 'weight' ? true : isPartial,
        unitsPerPack: product.unitType === 'piece' && isPartial ? this.state.unitsPerPack : null,
        wholesalePriceCents: product.wholesalePriceCents,
        saleUnitPriceCents: product.saleUnitPriceCents ?? null,
      });
      if (creditCents <= 0) {
        return {
          ok: false,
          reason: 'Returned quantity is too small to produce a non-zero credit.',
        };
      }
      return { ok: true, creditCents };
    } catch (err) {
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'Enter a valid return quantity.',
      };
    }
  }

  async submit(signature: SignatureOutcome): Promise<PosReturnSubmission | null> {
    if (this.state.saving) return null;

    const product = this.getSelectedProduct();
    if (!product) {
      this.set({ ...this.state, error: 'Select the product being returned.' });
      return null;
    }

    const preview = this.previewCredit();
    if (!preview.ok) {
      this.set({ ...this.state, error: preview.reason });
      return null;
    }

    if (this.state.reason === 'other' && !this.state.note.trim()) {
      this.set({
        ...this.state,
        error: 'Enter a brief note explaining the return when reason is "Other".',
      });
      return null;
    }

    if (!this.state.photo) {
      this.set({
        ...this.state,
        error: 'Take an evidence photo of the returned item before saving.',
      });
      return null;
    }

    const isPartial = product.unitType === 'weight' ? true : this.state.mode === 'partial';
    const hasSaleLink = product.saleUuid != null && product.saleLineNo != null;

    const submission: PosReturnSubmission = {
      uuid: this.pendingUuid ?? this.options.generateUuid(),
      shopId: this.options.shopId,
      productId: product.id,
      batchId: product.batchId ?? null,
      saleUuid: hasSaleLink ? product.saleUuid! : null,
      saleLineNo: hasSaleLink ? product.saleLineNo! : null,
      returnUnit: product.unitType,
      quantityReturned: this.state.quantityReturned,
      unitsPerPack: product.unitType === 'piece' && isPartial ? this.state.unitsPerPack : null,
      isPartial,
      creditCents: preview.creditCents,
      reason: this.state.reason,
      note: this.state.note.trim() ? this.state.note.trim() : null,
      photoPath: this.state.photo.uri,
      photoSha256: this.state.photo.sha256,
      signatureReceived: signature.status === 'signed',
      signerName: signature.status === 'signed' ? signature.signerName : null,
      signatureRefusedReason: signature.status === 'refused' ? signature.refusalReason : null,
      returnedAt: this.state.photo.capturedAt,
    };

    this.pendingUuid = submission.uuid;
    this.set({ ...this.state, saving: true, error: null });
    try {
      await this.options.repository.saveReturn(submission);
      this.pendingUuid = null;
      this.set({
        ...this.state,
        saving: false,
        savedCount: this.state.savedCount + 1,
        photo: null,
        note: '',
        error: null,
        lastSaved: {
          uuid: submission.uuid,
          productName: product.name,
          creditCents: submission.creditCents,
        },
      });
      return submission;
    } catch (err) {
      this.set({
        ...this.state,
        saving: false,
        error:
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Could not save the return to the device. Try again.',
      });
      return null;
    }
  }
}
