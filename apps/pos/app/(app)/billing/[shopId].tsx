import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { fromCents, toCents } from '@jogylink/shared';
import {
  getPosBillingRepository,
  type PosSellableItem,
  type PosShopSummary,
} from '../../../src/billing/repository';
import {
  PosBalanceBanner,
  PosMoneyDisplay,
  PosProductRow,
  PosSyncBanner,
  posPalette,
} from '../../../src/components/PosBillingComponents';

export default function PosBillingScreen() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>();
  const router = useRouter();
  const repo = getPosBillingRepository();

  const [shop, setShop] = useState<PosShopSummary | null>(null);
  const [catalog, setCatalog] = useState<PosSellableItem[]>([]);
  const [search, setSearch] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [returnsDeducted, setReturnsDeducted] = useState<number>(0);

  useEffect(() => {
    if (shopId) {
      void repo.getShopById(shopId).then(setShop);
    }
  }, [shopId]);

  useEffect(() => {
    void repo.getSellableVanCatalog(search).then(setCatalog);
  }, [search]);

  const summary = useMemo(() => {
    let itemCount = 0;
    let goodsTotalCents = 0;
    for (const item of catalog) {
      const qty = quantities[item.productId] ?? 0;
      if (qty > 0) {
        itemCount += 1;
        goodsTotalCents += toCents(item.wholesalePrice) * qty;
      }
    }
    const returnsCents = Math.min(goodsTotalCents, toCents(returnsDeducted));
    const netBillCents = Math.max(0, goodsTotalCents - returnsCents);
    return {
      itemCount,
      goodsTotal: fromCents(goodsTotalCents),
      returnsAmount: fromCents(returnsCents),
      netBill: fromCents(netBillCents),
    };
  }, [catalog, quantities, returnsDeducted]);

  if (!shop) return null;

  function handleProceedToPayment() {
    const selectedLines = catalog
      .filter((item) => (quantities[item.productId] ?? 0) > 0)
      .map((item) => ({
        productId: item.productId,
        batchId: item.batchId,
        batchCode: item.batchCode,
        qty: quantities[item.productId]!,
        priceType: 'wholesale' as const,
      }));

    if (selectedLines.length === 0) return;

    router.push({
      pathname: '/(app)/payment',
      params: {
        shopId: shop!.id,
        linesJson: JSON.stringify(selectedLines),
        goodsTotal: String(summary.goodsTotal),
        returnsDeducted: String(summary.returnsAmount),
        netBill: String(summary.netBill),
      },
    });
  }

  return (
    <View style={{ flex: 1, backgroundColor: posPalette.cream }}>
      {/* Header Strip */}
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
        <Pressable onPress={() => router.back()}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.white }}>
            {'< Shops'}
          </Text>
        </Pressable>
        <Text style={{ fontSize: 22, fontWeight: '800', color: posPalette.white }}>JOGYLINK</Text>
        <View style={{ width: 60 }} />
      </View>

      <PosSyncBanner pendingCount={repo.getSyncStatus().pending} />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 220 }}>
        {/* C4 Balance Banner at the top of the screen */}
        <PosBalanceBanner shop={shop} />

        {/* C16 Search Bar */}
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search product or scan barcode..."
          placeholderTextColor={posPalette.stone}
          style={{
            height: 56,
            backgroundColor: posPalette.white,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: posPalette.lightSand,
            paddingHorizontal: 16,
            fontSize: 18,
            color: posPalette.charcoal,
          }}
        />

        {/* C5 Product Rows */}
        {catalog.map((item) => (
          <PosProductRow
            key={`${item.productId}-${item.batchCode}`}
            item={item}
            quantity={quantities[item.productId] ?? 0}
            onChangeQuantity={(nextQty) =>
              setQuantities((prev) => ({ ...prev, [item.productId]: nextQty }))
            }
          />
        ))}
      </ScrollView>

      {/* Sticky Bottom Action Bar (Level 2 Elevation, 72px primary action) */}
      <View
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: posPalette.white,
          borderTopWidth: 1,
          borderTopColor: posPalette.lightSand,
          padding: 16,
          gap: 12,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 18, fontWeight: '600', color: posPalette.charcoal }}>
            ITEMS: {summary.itemCount}
          </Text>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <Text style={{ fontSize: 18, color: posPalette.charcoal }}>
              GOODS TOTAL: <PosMoneyDisplay amount={summary.goodsTotal} />
            </Text>
            {summary.returnsAmount > 0 ? (
              <Text style={{ fontSize: 18, color: posPalette.charcoal }}>
                RETURNS: <PosMoneyDisplay amount={-summary.returnsAmount} />
              </Text>
            ) : null}
            <Text style={{ fontSize: 20, fontWeight: '700', color: posPalette.charcoal }}>
              NET BILL: <PosMoneyDisplay amount={summary.netBill} size="h2" />
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setReturnsDeducted((prev) => (prev === 0 ? 600 : 0))}
            style={{
              height: 72,
              paddingHorizontal: 16,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: posPalette.charcoal,
              backgroundColor: posPalette.white,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: posPalette.charcoal }}>
              + ADD RETURN
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={summary.itemCount === 0}
            onPress={handleProceedToPayment}
            style={{
              flex: 1,
              height: 72,
              borderRadius: 6,
              backgroundColor:
                summary.itemCount === 0 ? posPalette.lightSand : posPalette.bucketRed,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              style={{
                fontSize: 20,
                fontWeight: '700',
                color: summary.itemCount === 0 ? posPalette.stone : posPalette.white,
              }}
            >
              TAKE PAYMENT
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
