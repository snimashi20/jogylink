import { ScrollView, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { OfflineBanner } from '../components/Banner';
import { theme } from '../theme';
import type { RejectedEvent } from '../storage';
import type { SyncState } from '../sync/types';
import { describePhase, describeRetry, describeType, describeWhen } from './sync-status-text';

/**
 * POS Sync status (M6).
 *
 * The one screen a worker opens when they are worried, so it answers the worry directly: is my
 * work safe, and has the office got it yet? Those are two different questions and the screen
 * keeps them apart — everything is always saved on the phone; "sent" is what the number counts.
 *
 * Written as presentation only, with the state passed in, so the wording and the counting rules
 * can be tested without a database, a network or a device.
 */

export interface SyncStatusScreenProps {
  status: 'starting' | 'ready' | 'unavailable';
  problem: string | null;
  state: SyncState;
  rejected: readonly RejectedEvent[];
  busy?: boolean;
  onSyncNow: () => void;
  onRetryRejected: () => void;
  /** Shown when the worker arrived here from the blocked sign-out. */
  notice?: string | null;
  now?: Date;
}

export function SyncStatusScreen({
  status,
  problem,
  state,
  rejected,
  busy = false,
  onSyncNow,
  onRetryRejected,
  notice,
  now = new Date(),
}: SyncStatusScreenProps) {
  const total = state.pending + state.needsAttention;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.bg }}
      contentContainerStyle={{ padding: 20, gap: 16 }}
    >
      <Text style={{ fontSize: 26, fontWeight: '700', color: theme.colors.text }}>Sync status</Text>

      {notice ? <OfflineBanner>{notice}</OfflineBanner> : null}

      {status === 'unavailable' ? (
        <OfflineBanner>
          {problem ??
            'The offline store could not be opened on this phone. Tell the office before you carry on selling.'}
        </OfflineBanner>
      ) : null}

      {!state.connected ? (
        <OfflineBanner>
          No signal. Everything you have done is saved on this phone and goes up by itself when you
          are back in coverage.
        </OfflineBanner>
      ) : null}

      {/* The headline: what is waiting. */}
      <View
        style={{
          backgroundColor: '#FFFFFF',
          borderColor: theme.colors.border,
          borderWidth: 1,
          borderRadius: 12,
          padding: 20,
          gap: 4,
        }}
      >
        <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
          Waiting to be sent
        </Text>
        <Text
          accessibilityLabel={`${total} ${total === 1 ? 'item' : 'items'} waiting to be sent`}
          style={{ fontSize: 48, fontWeight: '700', color: theme.colors.text }}
        >
          {total}
        </Text>
        <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
          {describePhase(state.phase, state.pending)}
        </Text>
      </View>

      <Row label="Last sent" value={describeWhen(state.lastSyncedAt, now)} />
      <Row label="Last tried" value={describeWhen(state.lastAttemptAt, now)} />
      {state.lastUploaded > 0 ? (
        <Row
          label="Sent in the last run"
          value={`${state.lastUploaded} ${state.lastUploaded === 1 ? 'item' : 'items'}`}
        />
      ) : null}

      {state.lastError ? (
        <View
          accessibilityRole="alert"
          style={{
            backgroundColor: theme.colors.amberBg,
            borderRadius: 12,
            padding: 16,
            gap: 4,
          }}
        >
          <Text
            style={{ fontSize: theme.minText, fontWeight: '700', color: theme.colors.amberText }}
          >
            The last attempt did not get through
          </Text>
          <Text style={{ fontSize: theme.minText, color: theme.colors.amberText }}>
            {state.lastError} Nothing was lost — it will be sent again
            {state.nextRetryAt ? ` ${describeRetry(state.nextRetryAt, now)}` : ' shortly'}.
          </Text>
        </View>
      ) : null}

      <Button
        label="Send now"
        onPress={onSyncNow}
        busy={busy}
        disabledReason={
          status !== 'ready'
            ? 'The offline store is not open on this phone, so nothing can be sent from here.'
            : total === 0
              ? 'Everything on this phone has reached the office.'
              : null
        }
      />

      {rejected.length > 0 ? (
        <View style={{ gap: 12, marginTop: 8 }}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: theme.colors.text }}>
            The office could not accept {rejected.length === 1 ? 'this' : 'these'}
          </Text>
          <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
            Still saved on this phone, and not deleted. Show this screen to the office — they can
            tell you what to do, and you can try again after they fix it.
          </Text>
          {rejected.map((event) => (
            <View
              key={event.uuid}
              style={{
                backgroundColor: '#FFFFFF',
                borderColor: theme.colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
                gap: 4,
              }}
            >
              <Text
                style={{ fontSize: theme.minText, fontWeight: '700', color: theme.colors.text }}
              >
                {describeType(event.type)} · {describeWhen(event.createdAt, now)}
              </Text>
              <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
                {event.reason}
              </Text>
              <Text style={{ fontSize: 14, color: theme.colors.muted }}>
                Reference {event.uuid.slice(0, 8)} · {event.attempts}{' '}
                {event.attempts === 1 ? 'try' : 'tries'}
              </Text>
            </View>
          ))}
          <Button
            label="Try these again"
            onPress={onRetryRejected}
            busy={busy}
            disabledReason={
              status === 'ready'
                ? null
                : 'The offline store is not open on this phone, so nothing can be sent from here.'
            }
          />
        </View>
      ) : null}

      <Text style={{ fontSize: 14, color: theme.colors.muted, marginTop: 8 }}>
        Nothing on this phone is ever deleted because it failed to send.
      </Text>
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>{label}</Text>
      <Text style={{ fontSize: theme.minText, color: theme.colors.text, fontWeight: '600' }}>
        {value}
      </Text>
    </View>
  );
}
