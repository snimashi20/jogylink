import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { RETURN_REASONS, type ReturnReason } from '@jogylink/shared';
import { OfflineBanner } from '../components/Banner';
import { EmptyState } from '../components/EmptyState';
import { PhotoCapture } from '../components/PhotoCapture';
import { QuantityStepper } from '../components/QuantityStepper';
import { SignatureReminder } from '../components/SignatureReminder';
import type { PhotoCaptureAdapter } from '../returns/photo-controller';
import {
  formatPosRupees,
  ReturnFormController,
  type PosReturnProductOption,
  type PosReturnRepositoryPort,
  type PosReturnSubmission,
} from '../returns/return-form-controller';
import { theme } from '../theme';

const REASON_LABELS: Record<ReturnReason, string> = {
  expired: 'Expired',
  damaged: 'Damaged',
  quality: 'Quality issue',
  other: 'Other',
};

export interface PartialReturnScreenProps {
  shopId: string;
  shopName: string;
  products: readonly PosReturnProductOption[];
  repository: PosReturnRepositoryPort;
  photoAdapter: PhotoCaptureAdapter;
  generateUuid: () => string;
  offlineMessage?: string;
  onSaved?: (submission: PosReturnSubmission) => void;
  onSwitchToWhole?: () => void;
}

/**
 * POS Partial Return screen — pro-rata credit for opened packs (loose pieces) and loose weight (g).
 *
 * Uses `@jogylink/shared`'s `calculateReturnCreditCents` (pure integer half-up rounding) so the
 * figure shown to the shopkeeper in the van matches the server to the exact cent.
 */
export function PartialReturnScreen({
  shopId,
  shopName,
  products,
  repository,
  photoAdapter,
  generateUuid,
  offlineMessage,
  onSaved,
  onSwitchToWhole,
}: PartialReturnScreenProps) {
  const controller = useMemo(
    () =>
      new ReturnFormController({
        mode: 'partial',
        shopId,
        products,
        repository,
        generateUuid,
      }),
    [generateUuid, products, repository, shopId],
  );

  const [state, setState] = useState(controller.getState);
  const [packSizeDraft, setPackSizeDraft] = useState(() =>
    state.unitsPerPack != null ? String(state.unitsPerPack) : '',
  );

  useEffect(() => controller.subscribe(() => setState(controller.getState())), [controller]);
  useEffect(() => {
    setPackSizeDraft(state.unitsPerPack != null ? String(state.unitsPerPack) : '');
  }, [state.selectedProductId, state.unitsPerPack]);

  const selectedProduct = controller.getSelectedProduct();
  const preview = controller.previewCredit();

  return (
    <ScrollView
      contentContainerStyle={{
        padding: 24,
        gap: 20,
        backgroundColor: theme.colors.bg,
        flexGrow: 1,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ gap: 6 }}>
        <Text
          accessibilityRole="header"
          style={{ fontSize: 30, fontWeight: '800', color: theme.colors.text }}
        >
          Partial / loose return
        </Text>
        <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
          {shopName} · Pro-rata credit for opened packs or loose grams
        </Text>
      </View>

      {offlineMessage ? <OfflineBanner>{offlineMessage}</OfflineBanner> : null}

      {state.lastSaved ? (
        <View
          accessibilityRole="alert"
          style={{
            backgroundColor: theme.colors.amberBg,
            borderRadius: 12,
            padding: 16,
            gap: 6,
          }}
        >
          <Text style={{ fontSize: 20, fontWeight: '800', color: theme.colors.amberText }}>
            Partial return saved ({formatPosRupees(state.lastSaved.creditCents)} credited)
          </Text>
          <Text
            style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.amberText }}
          >
            Seal {state.lastSaved.productName} and place it into the VAN-QUARANTINE crate now.
          </Text>
        </View>
      ) : null}

      {onSwitchToWhole ? (
        <Pressable
          accessibilityRole="button"
          onPress={onSwitchToWhole}
          style={{
            minHeight: theme.minTarget,
            borderRadius: 12,
            borderWidth: 2,
            borderColor: theme.colors.border,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 16,
            backgroundColor: '#FFFFFF',
          }}
        >
          <Text style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.text }}>
            Unopened full pack? Switch to Whole Return
          </Text>
        </Pressable>
      ) : null}

      {products.length === 0 ? (
        <EmptyState
          title="No products cached on device"
          description="Connect and sync the POS catalogue before capturing returns."
        />
      ) : (
        <>
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: theme.colors.text }}>
              1. Select product
            </Text>
            {products.map((product) => {
              const selected = product.id === state.selectedProductId;
              const basisCents = product.saleUnitPriceCents ?? product.wholesalePriceCents;
              const unitLabel = product.unitType === 'weight' ? 'kg' : 'pack';
              return (
                <Pressable
                  key={product.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => controller.selectProduct(product.id)}
                  style={{
                    minHeight: theme.minTarget,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor: selected ? theme.colors.primary : theme.colors.border,
                    padding: 16,
                    backgroundColor: '#FFFFFF',
                    gap: 4,
                  }}
                >
                  <Text style={{ fontSize: 20, fontWeight: '700', color: theme.colors.text }}>
                    {product.name}
                  </Text>
                  <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
                    {product.sku} · {formatPosRupees(basisCents)} / {unitLabel}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {selectedProduct?.unitType === 'piece' ? (
            <View style={{ gap: 16 }}>
              <View style={{ gap: 8 }}>
                <Text
                  style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.text }}
                >
                  2a. Total pieces in one full pack (required — check packet label)
                </Text>
                <TextInput
                  accessibilityLabel="Total pieces in one full pack"
                  value={packSizeDraft}
                  onChangeText={(text) => {
                    setPackSizeDraft(text);
                    const trimmed = text.trim();
                    if (!trimmed) {
                      controller.setUnitsPerPack(null);
                      return;
                    }
                    const parsed = Number(trimmed);
                    controller.setUnitsPerPack(
                      Number.isInteger(parsed) && parsed >= 2 ? parsed : null,
                    );
                  }}
                  keyboardType="number-pad"
                  placeholder="Enter pack size (e.g. 12)"
                  placeholderTextColor={theme.colors.muted}
                  style={{
                    minHeight: theme.minTarget,
                    borderWidth: 2,
                    borderColor:
                      state.unitsPerPack == null ? theme.colors.error : theme.colors.border,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    fontSize: 22,
                    fontWeight: '700',
                    color: theme.colors.text,
                    backgroundColor: '#FFFFFF',
                  }}
                />
              </View>
              <QuantityStepper
                label="2b. Loose pieces returned from opened pack"
                value={state.quantityReturned}
                min={1}
                max={state.unitsPerPack != null ? Math.max(1, state.unitsPerPack - 1) : undefined}
                onChange={(qty) => controller.setQuantityReturned(qty)}
              />
            </View>
          ) : selectedProduct?.unitType === 'weight' ? (
            <QuantityStepper
              label="2. Loose weight returned (grams)"
              value={state.quantityReturned}
              min={1}
              step={50}
              onChange={(grams) => controller.setQuantityReturned(grams)}
            />
          ) : null}

          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: theme.colors.text }}>
              3. Return reason
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {RETURN_REASONS.map((reason) => {
                const active = state.reason === reason;
                return (
                  <Pressable
                    key={reason}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => controller.setReason(reason)}
                    style={{
                      minHeight: theme.minTarget,
                      paddingHorizontal: 18,
                      borderRadius: 12,
                      borderWidth: 2,
                      borderColor: active ? theme.colors.primary : theme.colors.border,
                      backgroundColor: active ? theme.colors.primary : '#FFFFFF',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: theme.minText,
                        fontWeight: '700',
                        color: active ? theme.colors.onPrimary : theme.colors.text,
                      }}
                    >
                      {REASON_LABELS[reason]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              accessibilityLabel="Partial return note"
              value={state.note}
              onChangeText={(text) => controller.setNote(text)}
              placeholder={
                state.reason === 'other'
                  ? 'Describe the issue (required for Other)'
                  : 'Optional note (e.g. moisture inside packet)'
              }
              placeholderTextColor={theme.colors.muted}
              style={{
                minHeight: theme.minTarget,
                borderWidth: 2,
                borderColor: theme.colors.border,
                borderRadius: 12,
                paddingHorizontal: 14,
                fontSize: theme.minText,
                color: theme.colors.text,
                backgroundColor: '#FFFFFF',
              }}
            />
          </View>

          <View
            style={{
              borderRadius: 12,
              borderWidth: 2,
              borderColor: theme.colors.border,
              padding: 16,
              backgroundColor: '#FFFFFF',
              gap: 4,
            }}
          >
            <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
              Pro-rata shop credit
            </Text>
            <Text style={{ fontSize: 28, fontWeight: '800', color: theme.colors.text }}>
              {preview.ok ? formatPosRupees(preview.creditCents) : '—'}
            </Text>
            {selectedProduct && preview.ok ? (
              <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
                {selectedProduct.unitType === 'piece'
                  ? `${state.quantityReturned} of ${state.unitsPerPack} pieces`
                  : `${state.quantityReturned} g of 1,000 g`}
              </Text>
            ) : !preview.ok ? (
              <Text style={{ fontSize: theme.minText, color: theme.colors.error }}>
                {preview.reason}
              </Text>
            ) : null}
          </View>

          <PhotoCapture
            label="4. Evidence photo (required)"
            adapter={photoAdapter}
            value={state.photo}
            onChange={(photo) => controller.setPhoto(photo)}
          />

          {state.error ? (
            <Text
              accessibilityRole="alert"
              style={{ fontSize: theme.minText, fontWeight: '700', color: theme.colors.error }}
            >
              {state.error}
            </Text>
          ) : null}

          <SignatureReminder
            shopName={shopName}
            resetKey={state.savedCount}
            agreedSummary={
              preview.ok
                ? `Pro-rata return credit: ${formatPosRupees(preview.creditCents)}`
                : undefined
            }
            busy={state.saving}
            disabledReason={
              !preview.ok ? preview.reason : !state.photo ? 'Take the evidence photo first.' : null
            }
            onConfirm={async (signature) => {
              const saved = await controller.submit(signature);
              if (saved) onSaved?.(saved);
              return saved !== null;
            }}
          />
        </>
      )}
    </ScrollView>
  );
}
