import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { Button } from '../../../src/components/Button';
import { usePosReturnsRuntime, type PosReturnShopOption } from '../../../src/returns/runtime';
import { theme } from '../../../src/theme';

/** Picks the shop handing goods back, then opens the return form for it. */
export default function ReturnShopSelectRoute() {
  const router = useRouter();
  const runtime = usePosReturnsRuntime();
  const [shops, setShops] = useState<PosReturnShopOption[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!runtime) return;
    void runtime
      .getShops()
      .then((loaded) => {
        setShops([...loaded]);
        setProblem(loaded.length === 0 ? 'No shops came back from the server.' : null);
      })
      .catch(() => setProblem('Could not load shops. Check the connection and try again.'));
  }, [runtime]);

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
      {problem ? (
        <Text style={{ fontSize: 17, color: theme.colors.muted }}>{problem}</Text>
      ) : null}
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
