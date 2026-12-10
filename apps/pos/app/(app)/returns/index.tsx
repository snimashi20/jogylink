import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { getPosBillingRepository, type PosShopSummary } from '../../../src/billing/repository';
import { Button } from '../../../src/components/Button';
import { theme } from '../../../src/theme';

/** Picks the shop handing goods back, then opens the return form for it. */
export default function ReturnShopSelectRoute() {
  const router = useRouter();
  const [shops, setShops] = useState<PosShopSummary[]>([]);

  useEffect(() => {
    void getPosBillingRepository().getRouteShops().then(setShops);
  }, []);

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.bg }}
      contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 16 }}
    >
      <Text
        accessibilityRole="header"
        style={{ fontSize: 28, fontWeight: '800', color: theme.colors.text }}
      >
        Return from which shop?
      </Text>
      {shops.map((shop) => (
        <Button
          key={shop.id}
          label={shop.name}
          onPress={() =>
            router.push({
              pathname: '/(app)/returns/add',
              params: { shopId: shop.id, shopName: shop.name },
            })
          }
        />
      ))}
      <Button label="Back" onPress={() => router.replace('/')} />
    </ScrollView>
  );
}
