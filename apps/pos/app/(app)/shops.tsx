import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { getPosBillingRepository, type PosShopSummary } from '../../src/billing/repository';
import {
  PosMoneyDisplay,
  PosSyncBanner,
  posPalette,
} from '../../src/components/PosBillingComponents';

export default function PosShopSelectScreen() {
  const router = useRouter();
  const repo = getPosBillingRepository();
  const [query, setQuery] = useState('');
  const [shops, setShops] = useState<PosShopSummary[]>([]);
  const syncStatus = repo.getSyncStatus();

  useEffect(() => {
    void repo.getRouteShops(query).then(setShops);
  }, [query]);

  return (
    <View style={{ flex: 1, backgroundColor: posPalette.cream }}>
      {/* Red Header Strip */}
      <View
        style={{
          backgroundColor: posPalette.bucketRed,
          paddingHorizontal: 16,
          paddingVertical: 16,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Text style={{ fontSize: 24, fontWeight: '800', color: posPalette.white }}>
          JOGYLINK — SELECT SHOP
        </Text>
      </View>

      <PosSyncBanner pendingCount={syncStatus.pending} />

      <View style={{ padding: 16, gap: 16, flex: 1 }}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search shop name, code, or town..."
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

        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          {shops.map((shop) => {
            const isOverdue = shop.overdueDays > 0 && shop.outstandingBalance > 0;
            return (
              <Pressable
                key={shop.id}
                accessibilityRole="button"
                onPress={() => router.push(`/(app)/billing/${shop.id}`)}
                style={{
                  minHeight: 72,
                  backgroundColor: posPalette.white,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: posPalette.lightSand,
                  borderLeftWidth: isOverdue ? 4 : 1,
                  borderLeftColor: isOverdue ? posPalette.dangerCrimson : posPalette.lightSand,
                  padding: 16,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <View style={{ gap: 4, flex: 1 }}>
                  <Text style={{ fontSize: 20, fontWeight: '700', color: posPalette.charcoal }}>
                    {shop.name} {shop.locality ? `(${shop.locality})` : ''}
                  </Text>
                  <Text style={{ fontSize: 15, color: posPalette.stone }}>
                    {shop.code} · {shop.routeLabel}
                  </Text>
                  {isOverdue ? (
                    <Text
                      style={{ fontSize: 15, fontWeight: '700', color: posPalette.dangerCrimson }}
                    >
                      ✖ {shop.overdueDays} days overdue
                    </Text>
                  ) : null}
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 15, color: posPalette.stone }}>Balance</Text>
                  <PosMoneyDisplay amount={shop.outstandingBalance} size="h2" />
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}
