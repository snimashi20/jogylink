import { Pressable, Text, View } from 'react-native';
import { fromCents, toCents, type ExpiryStage } from '@jogylink/shared';
import type { PosSellableItem, PosShopSummary } from '../billing/repository';

export const posPalette = {
  bucketRed: '#E4002B',
  deepRed: '#A1001E',
  charcoal: '#231F20',
  cream: '#F5F0E8',
  white: '#FFFFFF',
  lightSand: '#E3DED6',
  stone: '#8A8178',
  freshGreen: '#2E7D4F',
  watchAmber: '#E8B931',
  actOrange: '#E07B39',
  dangerCrimson: '#8B0010',
  crimsonTint: '#FDF2F4',
} as const;

/** C3 — Money Display for React Native POS */
export function PosMoneyDisplay({
  amount,
  size = 'body',
}: {
  amount: number;
  size?: 'display' | 'h1' | 'h2' | 'body' | 'strong';
}) {
  const cents = toCents(amount);
  const isNegative = cents < 0;
  const formatted = fromCents(Math.abs(cents)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const fontSize = size === 'display' ? 40 : size === 'h1' ? 28 : size === 'h2' ? 24 : 18;
  const fontWeight = size === 'body' ? '500' : '700';

  return (
    <Text
      style={{
        fontSize,
        fontWeight,
        fontVariant: ['tabular-nums'],
        color: isNegative ? posPalette.dangerCrimson : posPalette.charcoal,
      }}
    >
      {isNegative ? `-Rs ${formatted}` : `Rs ${formatted}`}
    </Text>
  );
}

/** C13 — Amber Offline Queue Banner (Watch Amber #E8B931 with dark text #231F20) */
export function PosSyncBanner({ pendingCount }: { pendingCount: number }) {
  if (pendingCount <= 0) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: posPalette.watchAmber,
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: posPalette.lightSand,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: '700', color: posPalette.charcoal }}>
        (!) Working offline — {pendingCount} {pendingCount === 1 ? 'bill' : 'bills'} waiting to sync
      </Text>
    </View>
  );
}

/** C4 — Balance Banner (POS; 40px Display balance, crimson left bar when overdue) */
export function PosBalanceBanner({ shop }: { shop: PosShopSummary }) {
  const isOverdue = shop.overdueDays > 0 && shop.outstandingBalance > 0;
  const title = shop.locality ? `${shop.name}, ${shop.locality}` : shop.name;

  return (
    <View
      style={{
        backgroundColor: isOverdue ? posPalette.crimsonTint : posPalette.white,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: posPalette.lightSand,
        borderLeftWidth: isOverdue ? 4 : 1,
        borderLeftColor: isOverdue ? posPalette.dangerCrimson : posPalette.lightSand,
        padding: 16,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text
          style={{
            fontSize: 20,
            fontWeight: '700',
            color: posPalette.charcoal,
            textTransform: 'uppercase',
          }}
        >
          {title}
        </Text>
        <Text style={{ fontSize: 15, fontWeight: '600', color: posPalette.stone }}>
          {shop.code}
        </Text>
      </View>

      <Text
        style={{
          fontSize: 15,
          fontWeight: '600',
          color: posPalette.stone,
          textTransform: 'uppercase',
        }}
      >
        OUTSTANDING BALANCE
      </Text>

      <PosMoneyDisplay amount={shop.outstandingBalance} size="display" />

      {shop.lastPaidAmount !== null && shop.lastPaidDate ? (
        <Text style={{ fontSize: 15, color: posPalette.stone }}>
          Last paid: Rs {shop.lastPaidAmount.toFixed(2)} on {shop.lastPaidDate}
        </Text>
      ) : null}

      {isOverdue ? (
        <View
          style={{
            alignSelf: 'flex-start',
            backgroundColor: posPalette.dangerCrimson,
            borderRadius: 999,
            paddingHorizontal: 12,
            paddingVertical: 4,
            marginTop: 4,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: '700', color: posPalette.white }}>
            ✖ {shop.overdueDays} {shop.overdueDays === 1 ? 'day' : 'days'} overdue
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function getStageVisual(stage: ExpiryStage) {
  switch (stage) {
    case 'safe':
      return { bg: posPalette.freshGreen, fg: posPalette.white, icon: '●', label: 'Safe' };
    case 'watch':
      return { bg: posPalette.watchAmber, fg: posPalette.charcoal, icon: '△', label: 'Watch' };
    case 'act_now':
      return { bg: posPalette.actOrange, fg: posPalette.white, icon: '▲', label: 'Act now' };
    case 'blocked':
      return { bg: posPalette.dangerCrimson, fg: posPalette.white, icon: '✖', label: 'Blocked' };
  }
}

/** C5 — Product Row (POS; 64x64px steppers with 12px spacing and FEFO expiry chip) */
export function PosProductRow({
  item,
  quantity,
  onChangeQuantity,
}: {
  item: PosSellableItem;
  quantity: number;
  onChangeQuantity: (nextQty: number) => void;
}) {
  const stage = getStageVisual(item.expiryStage);
  const isBlocked = item.expiryStage === 'blocked';
  const canDecrement = quantity > 0;
  const canIncrement = !isBlocked && quantity < item.qtyOnVan;

  return (
    <View
      style={{
        backgroundColor: posPalette.white,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: isBlocked ? posPalette.dangerCrimson : posPalette.lightSand,
        padding: 16,
        gap: 12,
      }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: posPalette.charcoal }}>
          {item.name}
        </Text>
        <Text style={{ fontSize: 18, color: posPalette.stone }}>
          Rs {item.wholesalePrice.toFixed(2)} | Batch {item.batchCode}
        </Text>
        <View
          style={{
            alignSelf: 'flex-start',
            backgroundColor: stage.bg,
            borderRadius: 999,
            paddingHorizontal: 12,
            paddingVertical: 4,
            marginTop: 4,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: '700', color: stage.fg }}>
            {stage.icon} {stage.label} — {isBlocked ? 'expired' : `${item.daysLeft} days left`}
          </Text>
        </View>
      </View>

      {/* 64x64px buttons with 12px gap so a mis-tap in sunlight hits empty space */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 12,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${item.name}`}
          disabled={!canDecrement}
          onPress={() => canDecrement && onChangeQuantity(quantity - 1)}
          style={{
            width: 64,
            height: 64,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: canDecrement ? posPalette.charcoal : posPalette.lightSand,
            backgroundColor: canDecrement ? posPalette.white : posPalette.lightSand,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 28, fontWeight: '700', color: posPalette.charcoal }}>−</Text>
        </Pressable>

        <Text
          style={{
            minWidth: 48,
            textAlign: 'center',
            fontSize: 24,
            fontWeight: '700',
            fontVariant: ['tabular-nums'],
            color: posPalette.charcoal,
          }}
        >
          {quantity}
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${item.name}`}
          disabled={!canIncrement}
          onPress={() => canIncrement && onChangeQuantity(quantity + 1)}
          style={{
            width: 64,
            height: 64,
            borderRadius: 6,
            backgroundColor: canIncrement ? posPalette.bucketRed : posPalette.lightSand,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            style={{
              fontSize: 28,
              fontWeight: '700',
              color: canIncrement ? posPalette.white : posPalette.stone,
            }}
          >
            +
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
