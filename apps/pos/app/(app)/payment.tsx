import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  fromCents,
  toCents,
  type PaymentType,
  type SaleLineInput,
  type SaleResponse,
} from '@jogylink/shared';
import { useAuth } from '../../src/auth/AuthProvider';
import { printSingleCopySaleReceipt } from '../../src/billing/printer';
import {
  getPosBillingRepository,
  type PosPaymentMethod,
  type PosShopSummary,
} from '../../src/billing/repository';
import { PosMoneyDisplay, posPalette } from '../../src/components/PosBillingComponents';

function generateClientUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export default function PosPaymentScreen() {
  const params = useLocalSearchParams<{
    shopId: string;
    linesJson: string;
    goodsTotal: string;
    returnsDeducted: string;
    netBill: string;
  }>();
  const router = useRouter();
  const { state } = useAuth();
  const repo = getPosBillingRepository();

  const saleIdRef = useRef<string | null>(null);
  const [shop, setShop] = useState<PosShopSummary | null>(null);
  const [mode, setMode] = useState<PaymentType>('part_cash');
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('cash');
  const [paidInput, setPaidInput] = useState<string>('0');
  const [savedSale, setSavedSale] = useState<SaleResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const netBill = Number(params.netBill ?? 0);
  const returnsDeducted = Number(params.returnsDeducted ?? 0);

  useEffect(() => {
    if (params.shopId) {
      void repo.getShopById(params.shopId).then((loaded) => {
        setShop(loaded);
        if (loaded) {
          const totalDue = fromCents(toCents(loaded.outstandingBalance) + toCents(netBill));
          setMode('cash');
          setPaidInput(totalDue.toFixed(2));
        }
      });
    }
  }, [params.shopId, netBill]);

  if (!shop) return null;

  const previousBalanceCents = toCents(shop.outstandingBalance);
  const netBillCents = toCents(netBill);
  const totalDueCents = previousBalanceCents + netBillCents;
  const totalDue = fromCents(totalDueCents);

  const parsedPaidCents = Math.max(0, Math.min(totalDueCents, toCents(Number(paidInput) || 0)));
  const newOutstandingCents = totalDueCents - parsedPaidCents;
  const newOutstanding = fromCents(newOutstandingCents);

  const dueDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  function selectPaymentMode(nextMode: PaymentType) {
    if (savedSale) return;
    setMode(nextMode);
    if (nextMode === 'cash') {
      setPaidInput(totalDue.toFixed(2));
    } else if (nextMode === 'credit') {
      setPaidInput('0.00');
    }
  }

  async function handlePrintAndSave() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      let sale = savedSale;
      if (!sale) {
        if (!saleIdRef.current) {
          saleIdRef.current = generateClientUuid();
        }
        const lines = JSON.parse(params.linesJson ?? '[]') as SaleLineInput[];
        const servedByName = state.status === 'signed-in' ? state.user.name : 'K. Sunil';

        sale = await repo.saveSale(
          {
            id: saleIdRef.current,
            shopId: shop!.id,
            lines,
            returns: [],
            returnsDeducted,
            previousBalance: shop!.outstandingBalance,
            paidAmount: fromCents(parsedPaidCents),
            signatureReceived: false,
          },
          servedByName,
          paymentMethod,
        );
        setSavedSale(sale);
      }

      await printSingleCopySaleReceipt(sale);
      router.replace(`/(app)/signature/${sale.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: posPalette.cream }}>
      <View
        style={{
          backgroundColor: posPalette.bucketRed,
          paddingHorizontal: 16,
          paddingVertical: 14,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Pressable disabled={submitting || Boolean(savedSale)} onPress={() => router.back()}>
          <Text
            style={{
              fontSize: 18,
              fontWeight: '700',
              color: submitting || savedSale ? posPalette.lightSand : posPalette.white,
            }}
          >
            {'< Back'}
          </Text>
        </Pressable>
        <Text style={{ fontSize: 20, fontWeight: '800', color: posPalette.white }}>
          {shop.name.toUpperCase()}
        </Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        {/* Totals Summary Card */}
        <View
          style={{
            backgroundColor: posPalette.white,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: posPalette.lightSand,
            padding: 16,
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 18, color: posPalette.charcoal }}>PREVIOUS BALANCE</Text>
            <PosMoneyDisplay amount={shop.outstandingBalance} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 18, color: posPalette.charcoal }}>THIS BILL</Text>
            <PosMoneyDisplay amount={netBill} />
          </View>
          <View style={{ height: 1, backgroundColor: posPalette.lightSand }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: posPalette.charcoal }}>
              TOTAL DUE
            </Text>
            <PosMoneyDisplay amount={totalDue} size="h2" />
          </View>
        </View>

        {/* Payment Mode Selector */}
        <View
          style={{
            backgroundColor: posPalette.white,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: posPalette.lightSand,
            padding: 16,
            gap: 12,
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.charcoal }}>
            PAYMENT METHOD FOR AMOUNT COLLECTED
          </Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {(
              [
                { key: 'cash', label: 'CASH' },
                { key: 'payhere', label: 'PAYHERE' },
              ] as const
            ).map((option) => {
              const active = paymentMethod === option.key;
              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="button"
                  disabled={submitting || Boolean(savedSale)}
                  onPress={() => setPaymentMethod(option.key)}
                  style={{
                    flex: 1,
                    minHeight: 64,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: active ? posPalette.bucketRed : posPalette.charcoal,
                    backgroundColor: active ? posPalette.bucketRed : posPalette.white,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 8,
                    opacity: savedSale ? 0.6 : 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: '700',
                      color: active ? posPalette.white : posPalette.charcoal,
                      textAlign: 'center',
                    }}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.charcoal }}>
            HOW IS THE SHOP PAYING?
          </Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {(
              [
                { key: 'cash', label: 'FULL CASH' },
                { key: 'part_cash', label: 'PART CASH' },
                { key: 'credit', label: 'ALL CREDIT' },
              ] as const
            ).map((option) => {
              const active = mode === option.key;
              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="button"
                  disabled={submitting || Boolean(savedSale)}
                  onPress={() => selectPaymentMode(option.key)}
                  style={{
                    flex: 1,
                    minHeight: 64,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: active ? posPalette.bucketRed : posPalette.charcoal,
                    backgroundColor: active ? posPalette.bucketRed : posPalette.white,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 8,
                    opacity: savedSale ? 0.6 : 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: '700',
                      color: active ? posPalette.white : posPalette.charcoal,
                      textAlign: 'center',
                    }}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text
            style={{ fontSize: 18, fontWeight: '700', color: posPalette.charcoal, marginTop: 8 }}
          >
            AMOUNT PAID NOW (Rs)
          </Text>
          <TextInput
            value={paidInput}
            editable={mode === 'part_cash' && !savedSale}
            keyboardType="decimal-pad"
            onChangeText={setPaidInput}
            style={{
              height: 56,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: posPalette.charcoal,
              backgroundColor:
                mode === 'part_cash' && !savedSale ? posPalette.white : posPalette.cream,
              paddingHorizontal: 16,
              fontSize: 24,
              fontWeight: '700',
              color: posPalette.charcoal,
            }}
          />
        </View>

        {/* New Outstanding Balance Display (40px Display text per Rule 2) */}
        <View
          style={{
            backgroundColor: posPalette.white,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: posPalette.lightSand,
            padding: 16,
            gap: 6,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: '700', color: posPalette.stone }}>
            NEW OUTSTANDING BALANCE
          </Text>
          <PosMoneyDisplay amount={newOutstanding} size="display" />
          <Text style={{ fontSize: 18, color: posPalette.charcoal }}>
            Due by: {newOutstanding > 0 ? dueDate : 'Settled in full'}
          </Text>
        </View>

        {error ? (
          <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.dangerCrimson }}>
            {savedSale ? `Bill ${savedSale.receiptNo} is saved. Printer error: ${error}` : error}
          </Text>
        ) : null}

        {/* Single Primary Button: Print Receipt (1 copy kept by shop) */}
        <Pressable
          accessibilityRole="button"
          disabled={submitting}
          onPress={() => void handlePrintAndSave()}
          style={{
            height: 72,
            borderRadius: 6,
            backgroundColor: submitting ? posPalette.stone : posPalette.bucketRed,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 20, fontWeight: '700', color: posPalette.white }}>
            {submitting
              ? 'PRINTING RECEIPT…'
              : savedSale
                ? `RETRY PRINT RECEIPT (${savedSale.receiptNo})`
                : 'PRINT RECEIPT'}
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
