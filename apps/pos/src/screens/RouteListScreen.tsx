import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import type { PosRepository, RouteListShop } from '../storage';
import { PosMoneyDisplay, posPalette } from '../components/PosBillingComponents';
import {
  describeProgress,
  groupByRoute,
  nextShop,
  startOfBusinessDay,
  type RouteGroup,
} from './route-list-text';

export interface RouteListScreenProps {
  device: Pick<PosRepository, 'getRouteList'>;
  /** Tapping a shop goes to billing. Supplied by the route file so the screen stays testable. */
  onOpenShop: (shopId: string) => void;
  /** Injectable clock, so "today" is deterministic in tests. */
  now?: () => Date;
}

/**
 * The POS route list: the rider's round for the day, in visit order, saying what is left.
 *
 * Different from the shop picker on `shops.tsx`, which is a flat search for "bill this shop".
 * This screen answers the question the rider actually asks between stops: where am I in the
 * round, and which shop is next. So it is ordered rather than searchable, and every row says
 * whether it has been billed today.
 *
 * It reads the device database, never the network. A round is driven in places with no signal,
 * and a list that needs the server is a list that is blank exactly when it is needed.
 */
export function RouteListScreen({
  device,
  onOpenShop,
  now = () => new Date(),
}: RouteListScreenProps) {
  const [shops, setShops] = useState<RouteListShop[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const rows = await device.getRouteList(startOfBusinessDay(now()));
    setShops(rows);
  }, [device, now]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const next = shops ? nextShop(shops) : null;

  return (
    <View style={{ flex: 1, backgroundColor: posPalette.cream }}>
      <View
        style={{
          backgroundColor: posPalette.bucketRed,
          paddingHorizontal: 16,
          paddingVertical: 16,
        }}
      >
        <Text style={{ fontSize: 24, fontWeight: '800', color: posPalette.white }}>
          JOGYLINK — TODAY&apos;S ROUND
        </Text>
        <Text style={{ fontSize: 15, color: posPalette.white, marginTop: 4 }}>
          {shops === null ? 'Loading…' : describeProgress(shops)}
        </Text>
      </View>

      {shops !== null && shops.length > 0 ? (
        <View
          style={{
            backgroundColor: next ? posPalette.white : posPalette.freshGreen,
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderBottomColor: posPalette.lightSand,
          }}
        >
          <Text
            style={{
              fontSize: 17,
              fontWeight: '700',
              color: next ? posPalette.charcoal : posPalette.white,
            }}
          >
            {next ? `Next: ${next.name}` : 'Round complete — every shop billed'}
          </Text>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        {shops === null ? null : shops.length === 0 ? (
          <Text style={{ fontSize: 17, color: posPalette.stone }}>
            No shops on this device yet. Sync once with a signal to pull your round down.
          </Text>
        ) : (
          groupByRoute(shops).map((group) => (
            <RouteSection key={group.routeId ?? 'no-route'} group={group} onOpenShop={onOpenShop} />
          ))
        )}
      </ScrollView>
    </View>
  );
}

function RouteSection({
  group,
  onOpenShop,
}: {
  group: RouteGroup;
  onOpenShop: (shopId: string) => void;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 15, fontWeight: '700', color: posPalette.stone }}>
        {group.label.toUpperCase()} · {group.billed}/{group.shops.length}
      </Text>

      {group.shops.map((shop, index) => (
        <Pressable
          key={shop.id}
          accessibilityRole="button"
          accessibilityLabel={`${shop.name}, ${shop.billedToday ? 'billed today' : 'not yet billed'}`}
          onPress={() => onOpenShop(shop.id)}
          style={{
            minHeight: 72,
            backgroundColor: posPalette.white,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: posPalette.lightSand,
            borderLeftWidth: 4,
            borderLeftColor: shop.billedToday ? posPalette.freshGreen : posPalette.lightSand,
            padding: 16,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            // A billed shop is done, not disabled: a second bill is legitimate, so it stays
            // tappable and is only dimmed.
            opacity: shop.billedToday ? 0.7 : 1,
          }}
        >
          <View style={{ gap: 4, flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: posPalette.charcoal }}>
              {shop.visitOrder ?? index + 1}. {shop.name}
            </Text>
            <Text style={{ fontSize: 15, color: posPalette.stone }}>
              {shop.code}
              {shop.locality ? ` · ${shop.locality}` : ''}
            </Text>
            <Text
              style={{
                fontSize: 15,
                fontWeight: '700',
                color: shop.billedToday ? posPalette.freshGreen : posPalette.stone,
              }}
            >
              {shop.billedToday ? '✓ Billed today' : 'Not yet billed'}
            </Text>
          </View>

          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 15, color: posPalette.stone }}>Balance</Text>
            <PosMoneyDisplay amount={shop.balanceCents / 100} size="h2" />
          </View>
        </Pressable>
      ))}
    </View>
  );
}
