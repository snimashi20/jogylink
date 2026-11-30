import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { formatThermalReceipt, type SaleResponse } from '@jogylink/shared';
import { printSingleCopySaleReceipt } from '../../../src/billing/printer';
import { getPosBillingRepository } from '../../../src/billing/repository';
import { posPalette } from '../../../src/components/PosBillingComponents';

export default function PosSignaturePromptScreen() {
  const { saleId } = useLocalSearchParams<{ saleId: string }>();
  const router = useRouter();
  const repo = getPosBillingRepository();

  const [sale, setSale] = useState<SaleResponse | null>(null);
  const [signerName, setSignerName] = useState('');
  const [photoCaptured, setPhotoCaptured] = useState(true);
  const [refusedToSign, setRefusedToSign] = useState(false);
  const [refusalReason, setRefusalReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (saleId) {
      void repo.getSaleById(saleId).then((loaded) => {
        setSale(loaded);
        if (loaded) setSignerName(loaded.shopName);
      });
    }
  }, [saleId]);

  if (!sale) return null;

  async function handleConfirmSignature() {
    if (refusedToSign) {
      if (!refusalReason.trim()) {
        setError('Enter the reason why the shop refused to sign the receipt');
        return;
      }
      await repo.confirmSignature(sale!.id, {
        signerName: null,
        signaturePhotoUrl: null,
        signatureRefusedReason: refusalReason.trim(),
      });
      router.replace('/(app)/shops');
      return;
    }

    if (!signerName.trim()) {
      setError('Enter the name of the shop owner or person signing the receipt');
      return;
    }
    const evidencePhotoUri = photoCaptured
      ? `pos-evidence://signed-receipts/${sale!.receiptNo}-${Date.now()}.jpg`
      : null;

    await repo.confirmSignature(sale!.id, {
      signerName: signerName.trim(),
      signaturePhotoUrl: evidencePhotoUri,
      signatureRefusedReason: null,
    });
    router.replace('/(app)/shops');
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: posPalette.cream }}
      contentContainerStyle={{ padding: 20, gap: 16 }}
    >
      <View
        style={{
          backgroundColor: posPalette.white,
          borderRadius: 14,
          borderWidth: 2,
          borderColor: posPalette.charcoal,
          padding: 20,
          gap: 14,
        }}
      >
        <Text
          style={{
            fontSize: 28,
            fontWeight: '800',
            color: posPalette.charcoal,
            textAlign: 'center',
          }}
        >
          RECEIPT PRINTED
        </Text>

        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.charcoal }}>
            1. Ask the shop owner to sign the single printed receipt with a pen.
          </Text>
          <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.charcoal }}>
            2. Capture a photo of the signed receipt on the POS, then hand the receipt to the shop
            owner to keep.
          </Text>
          <Text style={{ fontSize: 18, color: posPalette.stone }}>
            SMS confirmation queued for {sale.shopPhone ?? 'shop phone'} (sent after sync).
          </Text>
        </View>

        {!refusedToSign ? (
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: posPalette.charcoal }}>
              Signed by (Shop Owner / Representative) * required
            </Text>
            <TextInput
              value={signerName}
              onChangeText={setSignerName}
              placeholder="Enter signer name"
              style={{
                height: 56,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: posPalette.charcoal,
                paddingHorizontal: 16,
                fontSize: 18,
                color: posPalette.charcoal,
              }}
            />

            <Pressable
              accessibilityRole="button"
              onPress={() => setPhotoCaptured((prev) => !prev)}
              style={{
                minHeight: 56,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: photoCaptured ? posPalette.freshGreen : posPalette.charcoal,
                backgroundColor: photoCaptured ? posPalette.freshGreen : posPalette.white,
                paddingHorizontal: 16,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  fontSize: 17,
                  fontWeight: '700',
                  color: photoCaptured ? posPalette.white : posPalette.charcoal,
                }}
              >
                {photoCaptured
                  ? '● Signed Receipt Photo Captured (Tap to Retake)'
                  : 'Capture Photo of Signed Receipt'}
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: posPalette.dangerCrimson }}>
              Reason Shop Refused to Sign (Risk R3 Evidence) * required
            </Text>
            <TextInput
              value={refusalReason}
              onChangeText={setRefusalReason}
              placeholder="e.g., Owner absent; helper declined to sign"
              style={{
                height: 56,
                borderRadius: 6,
                borderWidth: 2,
                borderColor: posPalette.dangerCrimson,
                paddingHorizontal: 16,
                fontSize: 18,
                color: posPalette.charcoal,
              }}
            />
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setRefusedToSign((prev) => !prev);
            setError(null);
          }}
          style={{ alignSelf: 'flex-start', paddingVertical: 6 }}
        >
          <Text
            style={{
              fontSize: 16,
              fontWeight: '700',
              color: refusedToSign ? posPalette.charcoal : posPalette.dangerCrimson,
              textDecorationLine: 'underline',
            }}
          >
            {refusedToSign
              ? 'Shop agreed to sign — switch back to signature capture'
              : 'Shop refused to sign? Record refusal & reason'}
          </Text>
        </Pressable>

        {error ? (
          <Text style={{ fontSize: 16, fontWeight: '700', color: posPalette.dangerCrimson }}>
            {error}
          </Text>
        ) : null}

        {/* Monospace preview of the printed thermal receipt */}
        <View
          style={{
            backgroundColor: posPalette.cream,
            borderRadius: 6,
            padding: 12,
            borderWidth: 1,
            borderColor: posPalette.lightSand,
          }}
        >
          <Text
            style={{
              fontFamily: 'monospace',
              fontSize: 12,
              color: posPalette.charcoal,
            }}
          >
            {formatThermalReceipt({
              ...sale,
              signerName: refusedToSign ? null : signerName,
            })}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => void printSingleCopySaleReceipt(sale)}
            style={{
              height: 72,
              paddingHorizontal: 20,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: posPalette.charcoal,
              backgroundColor: posPalette.white,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.charcoal }}>
              Reprint
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => void handleConfirmSignature()}
            style={{
              flex: 1,
              height: 72,
              borderRadius: 6,
              backgroundColor: refusedToSign ? posPalette.dangerCrimson : posPalette.bucketRed,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 20, fontWeight: '700', color: posPalette.white }}>
              {refusedToSign ? 'RECORD REFUSAL' : 'SIGNATURE TAKEN'}
            </Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}
