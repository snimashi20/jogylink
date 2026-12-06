import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { EmptyState } from '../../../src/components/EmptyState';
import type { PosReturnProductOption } from '../../../src/returns/return-form-controller';
import { usePosReturnsRuntime } from '../../../src/returns/runtime';
import { PartialReturnScreen } from '../../../src/screens/PartialReturnScreen';
import { theme } from '../../../src/theme';

export default function PartialReturnRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ shopId?: string; shopName?: string }>();
  const runtime = usePosReturnsRuntime();
  const [products, setProducts] = useState<readonly PosReturnProductOption[]>([]);

  const shopId = params.shopId ?? '';
  const shopName = params.shopName ?? 'Selected shop';

  useEffect(() => {
    if (runtime && shopId) {
      void runtime.getCachedProducts(shopId).then(setProducts);
    }
  }, [runtime, shopId]);

  if (!runtime || !shopId) {
    return (
      <View
        style={{ flex: 1, padding: 24, justifyContent: 'center', backgroundColor: theme.colors.bg }}
      >
        <EmptyState
          title="Partial return capture is waiting on route storage"
          description="Open this screen from a shop on your active route once M6 offline storage and the camera adapter are connected."
          actionLabel="Go back"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  return (
    <PartialReturnScreen
      shopId={shopId}
      shopName={shopName}
      products={products}
      repository={runtime.repository}
      photoAdapter={runtime.photoAdapter}
      generateUuid={runtime.generateUuid}
      onSwitchToWhole={() =>
        router.replace({ pathname: '/(app)/returns/add', params: { shopId, shopName } })
      }
    />
  );
}
