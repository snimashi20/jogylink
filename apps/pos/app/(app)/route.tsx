import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { RouteListScreen } from '../../src/screens/RouteListScreen';
import { SqlitePosRepository, openDeviceDatabase, type PosRepository } from '../../src/storage';
import { posPalette } from '../../src/components/PosBillingComponents';

/**
 * POS Route List.
 *
 * Opens the device database itself rather than reaching for a shared singleton, because there is
 * not one yet on this branch. When the sync runtime lands it should hand the same repository to
 * this screen instead, so the app opens the database once.
 */
export default function PosRouteScreen() {
  const router = useRouter();
  const [device, setDevice] = useState<PosRepository | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    openDeviceDatabase()
      .then((driver) => {
        if (!cancelled) setDevice(new SqlitePosRepository(driver));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) {
    return (
      <View style={{ flex: 1, backgroundColor: posPalette.cream, padding: 16 }}>
        <Text style={{ fontSize: 17, color: posPalette.dangerCrimson, fontWeight: '700' }}>
          This device&apos;s storage could not be opened, so the round cannot be shown. Sign out and
          in again, and tell the owner if it keeps happening.
        </Text>
      </View>
    );
  }

  if (device === null) {
    return (
      <View style={{ flex: 1, backgroundColor: posPalette.cream, padding: 16 }}>
        <Text style={{ fontSize: 17, color: posPalette.stone }}>Opening today&apos;s round…</Text>
      </View>
    );
  }

  return (
    <RouteListScreen
      device={device}
      onOpenShop={(shopId) => router.push(`/(app)/billing/${shopId}`)}
    />
  );
}
