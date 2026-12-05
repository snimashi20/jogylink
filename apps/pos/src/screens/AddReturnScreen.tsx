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

export interface AddReturnScreenProps {
  shopId: string;
  shopName: string;
  products: readonly PosReturnProductOption[];
  repository: PosReturnRepositoryPort;
  photoAdapter: PhotoCaptureAdapter;
  generateUuid: () => string;
  offlineMessage?: string;
  onSaved?: (submission: PosReturnSubmission) => void;
  onSwitchToPartial?: () => void;
}

/**
 * POS Add Return screen — whole-pack returns captured at a retail shop.
 *
 * All persistence goes through `PosReturnRepositoryPort.saveReturn(...)` (M6 boundary).
 * After saving, instructs the worker to place the returned packs into the sealed VAN-QUARANTINE crate.
 */
export function AddReturnScreen({
  shopId,
  shopName,
  products,
  repository,
  photoAdapter,
  generateUuid,
  offlineMessage,
  onSaved,
  onSwitchToPartial,
}: AddReturnScreenProps) {
  const wholeProducts = useMemo(() => products.filter((p) => p.unitType === 'piece'), [products]);

  const controller = useMemo(
    () =>
      new ReturnFormController({
        mode: 'whole',
        shopId,
        products: wholeProducts,
        repository,
        generateUuid,
      }),
    [generateUuid, repository, shopId, wholeProducts],
  );

  const [state, setState] = useState(controller.getState);
  useEffect(() => controller.subscribe(() => setState(controller.getState())), [controller]);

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
          Add whole return
        </Text>
        <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
          {shopName} · Whole unopened packs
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
            Return saved ({formatPosRupees(state.lastSaved.creditCents)} credited)
          </Text>
          <Text
            style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.amberText }}
          >
            Put {state.lastSaved.productName} into the sealed VAN-QUARANTINE crate immediately.
            Never mix returned items with good van stock.
          </Text>
        </View>
      ) : null}

      {onSwitchToPartial ? (
        <Pressable
          accessibilityRole="button"
          onPress={onSwitchToPartial}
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
            Opened pack or loose weight? Switch to Partial Return
          </Text>
        </Pressable>
      ) : null}

      {wholeProducts.length === 0 ? (
        <EmptyState
          title="No pack products available"
          description="Sync the route catalogue or switch to Partial Return for loose weight items."
        />
      ) : (
        <>
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: theme.colors.text }}>
              1. Select product
            </Text>
            {wholeProducts.map((product) => {
              const selected = product.id === state.selectedProductId;
              const basisCents = product.saleUnitPriceCents ?? product.wholesalePriceCents;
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
                    {product.sku}
                    {product.batchCode ? ` · Batch ${product.batchCode}` : ''} ·{' '}
                    {formatPosRupees(basisCents)} / pack
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {selectedProduct ? (
            <QuantityStepper
              label="2. Whole packs returned"
              value={state.quantityReturned}
              min={1}
              onChange={(qty) => controller.setQuantityReturned(qty)}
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
              accessibilityLabel="Return note"
              value={state.note}
              onChangeText={(text) => controller.setNote(text)}
              placeholder={
                state.reason === 'other'
                  ? 'Describe the issue (required for Other)'
                  : 'Optional note (e.g. torn seal)'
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
              Shop credit (wholesale)
            </Text>
            <Text style={{ fontSize: 28, fontWeight: '800', color: theme.colors.text }}>
              {preview.ok ? formatPosRupees(preview.creditCents) : '—'}
            </Text>
            {!preview.ok ? (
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
              preview.ok ? `Return credit: ${formatPosRupees(preview.creditCents)}` : undefined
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
